use mainframe_types::acp::content::{ContentBlock, ContentChunk};
use mainframe_types::acp::tool_call::{ToolCallContent, ToolCallStatus, ToolCallUpdate, ToolKind};
use mainframe_types::acp::update::{
    IdleStateUpdate, MessageUpsert, RunningStateUpdate, SessionState, SessionUpdate, StopReason,
};
use serde_json::{Value, json};

use super::{ChildProjection, ScopedUpdate};

pub(super) const ROOT: &str = "chat-1";
pub(super) const CHILD: &str = "chat-1/agent/a1";

pub(super) fn namespace(fields: Value) -> Option<Option<Value>> {
    Some(Some(json!({ "_mainframe.dev": fields })))
}

/// A launch's creation frame, as the encoder writes a sub-agent card.
pub(super) fn launch(call: &str, input: Value, parent: Option<&str>) -> SessionUpdate {
    let mut fields = json!({ "created": true, "subagent": true, "sourceToolCallId": call });
    if let Some(parent) = parent {
        fields["parentToolCallId"] = json!(format!("tool:{parent}"));
    }
    SessionUpdate::ToolCallUpdate(ToolCallUpdate {
        tool_call_id: format!("tool:{call}"),
        title: Some(Some("Find the flaky test".into())),
        kind: Some(Some(ToolKind::Think)),
        status: Some(Some(ToolCallStatus::InProgress)),
        content: None,
        locations: None,
        raw_input: Some(Some(input)),
        raw_output: None,
        capabilities: None,
        meta: namespace(fields),
    })
}

pub(super) fn prompt(text: &str) -> Value {
    json!({ "prompt": text, "description": "Find the flaky test", "subagent_type": "Explore" })
}

/// A new item under the launch `parent`, at sub-agent round `round`.
pub(super) fn child_text(id: &str, parent: &str, round: u64) -> SessionUpdate {
    SessionUpdate::AgentMessage(MessageUpsert {
        message_id: id.into(),
        content: Some(Some(vec![text(id)])),
        meta: namespace(json!({
            "created": true,
            "parentToolCallId": format!("tool:{parent}"),
            "turn": { "id": "turn:x", "part": 0, "role": "work", "round": round },
        })),
    })
}

pub(super) fn child_tool(call: &str, parent: &str) -> SessionUpdate {
    SessionUpdate::ToolCallUpdate(ToolCallUpdate {
        tool_call_id: format!("tool:{call}"),
        title: Some(Some("Run the tests".into())),
        kind: Some(Some(ToolKind::Execute)),
        status: Some(Some(ToolCallStatus::Pending)),
        content: None,
        locations: None,
        raw_input: Some(Some(json!({ "command": "cargo test" }))),
        raw_output: None,
        capabilities: None,
        meta: namespace(json!({ "created": true, "parentToolCallId": format!("tool:{parent}") })),
    })
}

pub(super) fn chunk(id: &str) -> SessionUpdate {
    SessionUpdate::AgentMessageChunk(ContentChunk {
        message_id: id.into(),
        content: text("more"),
        meta: None,
    })
}

pub(super) fn status(call: &str, status: ToolCallStatus, result: Option<&str>) -> SessionUpdate {
    SessionUpdate::ToolCallUpdate(ToolCallUpdate {
        tool_call_id: format!("tool:{call}"),
        title: None,
        kind: None,
        status: Some(Some(status)),
        content: result.map(|result| {
            Some(vec![ToolCallContent::Content {
                content: text(result),
            }])
        }),
        locations: None,
        raw_input: None,
        raw_output: None,
        capabilities: None,
        meta: None,
    })
}

pub(super) fn root_state(state: SessionState) -> SessionUpdate {
    SessionUpdate::StateUpdate(state)
}

pub(super) fn idle(reason: StopReason) -> SessionState {
    SessionState::Idle(IdleStateUpdate {
        stop_reason: Some(reason),
        ..IdleStateUpdate::default()
    })
}

pub(super) fn running() -> SessionState {
    SessionState::Running(RunningStateUpdate::default())
}

pub(super) fn text(text: &str) -> ContentBlock {
    ContentBlock::Text {
        text: text.into(),
        meta: None,
    }
}

/// Each frame as `session tag[:state]`, the order a client sees.
pub(super) fn tags(frames: &[ScopedUpdate]) -> Vec<String> {
    frames
        .iter()
        .map(|frame| {
            let wire = serde_json::to_value(&frame.update).unwrap();
            let tag = format!(
                "{} {}",
                frame.session_id,
                wire["sessionUpdate"].as_str().unwrap()
            );
            let state = wire
                .get("state")
                .and_then(|state| state.get("state").or(Some(state)))
                .and_then(Value::as_str);
            state.map_or(tag.clone(), |state| format!("{tag}:{state}"))
        })
        .collect()
}

pub(super) fn project_all(
    projection: &mut ChildProjection,
    updates: Vec<SessionUpdate>,
) -> Vec<ScopedUpdate> {
    updates
        .into_iter()
        .flat_map(|update| projection.project(update))
        .collect()
}
