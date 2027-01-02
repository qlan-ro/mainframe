//! Finds the tool call that the history of a chat without a live session leaves open.
use std::collections::HashSet;

use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
use mainframe_types::content::LeafContent;

use super::FINISHED_PLAN_PREFIX;

pub(crate) type ToolCall<'a> = (
    &'a str,
    &'a str,
    &'a std::collections::HashMap<String, serde_json::Value>,
);

/// The newest top-level tool call of the last turn that no result answered and
/// that `wanted` takes by name and id. Never a question. A prompt still
/// waiting in the queue is not a turn.
pub(crate) fn unanswered_tool_call(
    messages: &[ChatMessage],
    wanted: impl Fn(&str, &str) -> bool,
) -> Option<ToolCall<'_>> {
    let mut answered_tool_use_ids: HashSet<&str> = HashSet::new();
    for msg in messages.iter().rev().filter(|msg| !is_queued(msg)) {
        if ends_permission_search(msg) {
            return None;
        }
        for block in msg.content.iter().rev() {
            match block {
                MessageContent::Node(MessageContentNode::ToolResult {
                    tool_use_id,
                    content,
                    is_error,
                    ..
                }) => {
                    let is_permission_failure =
                        *is_error && content.contains("permission request failed");
                    if !is_permission_failure {
                        answered_tool_use_ids.insert(tool_use_id);
                    }
                }
                MessageContent::Node(MessageContentNode::ToolUse {
                    id,
                    name,
                    input,
                    parent_tool_use_id: None,
                    ..
                }) => {
                    let open =
                        name != "AskUserQuestion" && !answered_tool_use_ids.contains(id.as_str());
                    if open && wanted(name, id) {
                        return Some((name.as_str(), id.as_str(), input));
                    }
                }
                _ => {}
            }
        }
    }
    None
}

/// Asks again about a plan the last turn ended with. Codex writes one as plain text, and `asked`
/// names that text when the person had not answered yet.
pub(crate) fn finished_plan_request(
    chat_id: &str,
    messages: &[ChatMessage],
    asked: &[String],
) -> Option<ControlRequest> {
    let turn = messages.iter().rev().filter(|msg| !is_queued(msg));
    let plan = turn
        .take_while(|msg| !has_user_text(msg))
        .find(|msg| msg.r#type == ChatMessageType::Assistant && asked.contains(&msg.id))?;
    let text: String = plan.content.iter().filter_map(text_of).collect();
    (!text.trim().is_empty()).then(|| ControlRequest {
        request_id: format!("{FINISHED_PLAN_PREFIX}{chat_id}-{}", plan.id),
        tool_name: "ExitPlanMode".to_owned(),
        tool_use_id: plan.id.clone(),
        input: [
            ("plan".to_owned(), text.into()),
            ("allowedPrompts".to_owned(), serde_json::json!([])),
        ]
        .into(),
        suggestions: Vec::new(),
        decision_reason: None,
        options: None,
    })
}

fn text_of(block: &MessageContent) -> Option<&str> {
    match block {
        MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text),
        _ => None,
    }
}

fn has_user_text(msg: &ChatMessage) -> bool {
    msg.r#type == ChatMessageType::User && msg.content.iter().any(|b| text_of(b).is_some())
}

fn ends_permission_search(msg: &ChatMessage) -> bool {
    if has_user_text(msg) {
        return true;
    }

    if msg.r#type == ChatMessageType::Assistant
        && !msg
            .content
            .iter()
            .any(|b| matches!(b, MessageContent::Node(MessageContentNode::ToolUse { .. })))
    {
        return true;
    }

    false
}

fn is_queued(msg: &ChatMessage) -> bool {
    let metadata = msg.metadata.as_ref();
    metadata.and_then(|metadata| metadata.get("queued")?.as_bool()) == Some(true)
}
