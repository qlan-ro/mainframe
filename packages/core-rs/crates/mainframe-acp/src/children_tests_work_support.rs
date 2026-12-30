use mainframe_types::acp::tool_call::{ToolCallStatus, ToolCallUpdate, ToolKind};
use mainframe_types::acp::update::SessionUpdate;
use mainframe_types::background_task::{
    BackgroundTask, BackgroundTaskStatus, BackgroundTaskToolName, BackgroundWorkKind,
};
use serde_json::{Value, json};

use super::test_support::{ROOT, namespace};
use super::{ChildProjection, ScopedUpdate};

pub(super) fn reporting() -> ChildProjection {
    let mut projection = ChildProjection::new(ROOT);
    projection.report_background();
    projection
}

pub(super) fn task(id: &str, kind: BackgroundWorkKind, call: &str) -> BackgroundTask {
    BackgroundTask {
        id: id.into(),
        kind,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: call.into(),
        command: if kind == BackgroundWorkKind::Bash {
            "npm run dev".into()
        } else {
            String::new()
        },
        description: format!("work {id}"),
        output_path: None,
        started_at: 1,
        ended_at: None,
        status: BackgroundTaskStatus::Running,
        last_output_line: None,
        summary: None,
        usage: None,
        recovered: None,
        foreground: false,
        workflow_name: None,
        run_id: None,
        port: None,
    }
}

pub(super) fn shell(id: &str, call: &str) -> BackgroundTask {
    task(id, BackgroundWorkKind::Bash, call)
}

pub(super) fn ended(mut task: BackgroundTask, status: BackgroundTaskStatus) -> BackgroundTask {
    task.status = status;
    task.summary = Some("done".into());
    task
}

/// A shell call that returns once its command runs in the background.
pub(super) fn shell_launch(call: &str) -> SessionUpdate {
    SessionUpdate::ToolCallUpdate(ToolCallUpdate {
        tool_call_id: format!("tool:{call}"),
        title: Some(Some("npm run dev".into())),
        kind: Some(Some(ToolKind::Execute)),
        status: Some(Some(ToolCallStatus::InProgress)),
        content: None,
        locations: None,
        raw_input: Some(Some(
            json!({ "command": "npm run dev", "run_in_background": true }),
        )),
        raw_output: None,
        capabilities: None,
        meta: namespace(json!({ "created": true })),
    })
}

/// The wire form of a frame's state: its own, or the one a mirror carries.
pub(super) fn state_of(frame: &ScopedUpdate) -> Value {
    let wire = serde_json::to_value(&frame.update).unwrap();
    match wire["sessionUpdate"].as_str() {
        Some("subagent_update") => wire["state"].clone(),
        _ => wire,
    }
}

/// The `background` list a state frame carries; `None` when omitted.
pub(super) fn background(frame: &ScopedUpdate) -> Option<Value> {
    state_of(frame).get("background").cloned()
}

pub(super) fn wire(frame: &ScopedUpdate) -> Value {
    serde_json::to_value(&frame.update).unwrap()
}

pub(super) fn terminal(id: &str) -> Value {
    json!({ "type": "terminal", "terminalId": id })
}
