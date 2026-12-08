use mainframe_types::sync::LockExt as _;
use serde_json::Value;

use mainframe_adapter_api::SessionSink;
use mainframe_types::adapter::{MessageMetadata, MessageUsage};
use mainframe_types::chat::{MessageContent, TodoItem};
use mainframe_types::context::SkillFileEntry;
use mainframe_types::html_preview::strip_html_render_inputs;
use mainframe_types::todo_normalize::normalize_task_events;

use crate::session::{ClaudeSession, ClaudeSessionState};
use crate::skill_path::resolve_skill_path;
pub(crate) fn blocks_to_message_content(blocks: &[Value]) -> Vec<MessageContent> {
    let mut content: Vec<MessageContent> = blocks
        .iter()
        .filter_map(
            |b| match serde_json::from_value::<MessageContent>(b.clone()) {
                Ok(mc) => Some(mc),
                Err(err) => {
                    tracing::warn!(error = ?err,
                        "unrepresentable content block skipped"
                    );
                    None
                }
            },
        )
        .collect();
    strip_html_render_inputs(&mut content);
    content
}
fn has_representable_content(content: &[Value]) -> bool {
    content
        .iter()
        .any(|block| match block.get("type").and_then(Value::as_str) {
            Some("text") | Some("tool_use") => true,
            Some("thinking") => !block
                .get("thinking")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .is_empty(),
            _ => false,
        })
}

fn tag_block(block: &Value, parent_tool_use_id: &str) -> Value {
    let mut b = block.clone();
    if let Value::Object(map) = &mut b {
        map.insert(
            "parentToolUseId".to_string(),
            Value::String(parent_tool_use_id.to_string()),
        );
    }
    b
}
/// A sub-agent's assistant record as the blocks the parent's transcript
/// holds, tagged with the launching call: one conversion for the live stream
/// and for history's preview of a child (`history_agent_preview.rs`).
pub(crate) fn subagent_assistant_blocks(
    content: &[Value],
    parent_tool_use_id: &str,
) -> Vec<MessageContent> {
    let tagged: Vec<Value> = content
        .iter()
        .map(|b| tag_block(b, parent_tool_use_id))
        .collect();
    blocks_to_message_content(&tagged)
}

fn scan_attention_requests(content: &[Value], sink: &dyn SessionSink) {
    for block in content {
        if block.get("type").and_then(Value::as_str) != Some("tool_use") {
            continue;
        }
        if block.get("name").and_then(Value::as_str) != Some("PushNotification") {
            continue;
        }
        if let Some(message) = block
            .get("input")
            .and_then(|i| i.get("message"))
            .and_then(Value::as_str)
        {
            sink.on_attention_request(message);
        }
    }
}

pub(crate) fn handle_assistant_event(
    session: &ClaudeSession,
    event: &Value,
    sink: &dyn SessionSink,
) {
    let message = event.get("message");
    let usage = message.and_then(|m| m.get("usage"));

    if let Some(content) = message
        .and_then(|m| m.get("content"))
        .and_then(Value::as_array)
    {
        scan_attention_requests(content, sink);
    }

    let mut guard = session.state.lock_recover();
    let st: &mut ClaudeSessionState = &mut guard;

    let content = message
        .and_then(|m| m.get("content"))
        .and_then(Value::as_array);
    if let Some(parent) = event
        .get("parent_tool_use_id")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
    {
        if let Some(content) = content {
            let parent = crate::session::child_call(&st.active_tasks, event, parent).to_owned();
            let blocks = subagent_assistant_blocks(content, &parent);
            drop(guard);
            crate::session::emit_child(sink, event, &parent, blocks);
        }
        return;
    }
    if let Some(u) = usage {
        st.last_assistant_usage = serde_json::from_value::<MessageUsage>(u.clone()).ok();
    }
    let Some(content) = content else { return };
    st.partial.clear_block();

    tools::scan_tools(session, st, content, sink);
    st.presentation.observe_launches(content);
    let api_message_id = message
        .and_then(|m| m.get("id"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    let mut metadata = message_metadata(st, event, message, usage, content);
    if metadata.vendor_id.is_none() {
        st.presentation.invalidate(sink);
    }
    let context = presentation_context(st, event, api_message_id, &metadata, message, sink);
    if context.is_some() {
        st.presentation.stamp_prompt(&mut metadata);
    }
    let blocks = blocks_to_message_content(content);
    drop(guard);
    emit_message(blocks, metadata, context, sink);
}

#[path = "assistant_event_tools.rs"]
mod tools;

fn message_metadata(
    st: &mut ClaudeSessionState,
    event: &Value,
    message: Option<&Value>,
    usage: Option<&Value>,
    content: &[Value],
) -> MessageMetadata {
    let api_message_id = message
        .and_then(|m| m.get("id"))
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty());
    let vendor_id = match api_message_id {
        Some(mid)
            if has_representable_content(content)
                && st.seen_api_message_ids.insert(mid.to_string()) =>
        {
            Some(mid.to_string())
        }
        _ => event
            .get("uuid")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
    };
    MessageMetadata {
        out_of_turn: false,
        hidden_prompt_event: None,
        ended_tasks: Vec::new(),
        turn_group: None,
        model: message
            .and_then(|m| m.get("model"))
            .and_then(Value::as_str)
            .map(str::to_string),
        usage: usage.and_then(|u| serde_json::from_value::<MessageUsage>(u.clone()).ok()),
        vendor_id,
    }
}

fn emit_message(
    blocks: Vec<MessageContent>,
    metadata: MessageMetadata,
    context: Option<mainframe_types::transcript_presentation::TranscriptPresentation>,
    sink: &dyn SessionSink,
) {
    if let Some(context) = context {
        sink.on_message_with_presentation(blocks, Some(metadata), context);
    } else {
        sink.on_message(blocks, Some(metadata));
    }
}

fn presentation_context(
    st: &mut ClaudeSessionState,
    event: &Value,
    api_message_id: Option<&str>,
    metadata: &MessageMetadata,
    message: Option<&Value>,
    sink: &dyn SessionSink,
) -> Option<mainframe_types::transcript_presentation::TranscriptPresentation> {
    st.presentation.observe(
        event,
        api_message_id,
        metadata.vendor_id.as_deref(),
        message
            .and_then(|m| m.get("stop_reason"))
            .and_then(Value::as_str),
        sink,
    )
}
