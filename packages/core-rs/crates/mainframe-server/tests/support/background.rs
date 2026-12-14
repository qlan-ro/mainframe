//! Shared pieces of the background work wire tests: a turn on a provider that
//! reports background work, the tasks it runs, and the frames that show them.

use mainframe_background_tasks::tracker::{BackgroundTaskTracker, TaskSeed, TerminalUpdate};
use mainframe_types::adapter::ControlRequest;
use mainframe_types::background_task::{
    BackgroundTaskStatus, BackgroundTaskToolName, BackgroundWorkKind,
};
use mainframe_types::chat::MessageContent;
use serde_json::{Value, json};

use crate::gate_support::{Turn, is_withdrawal, running_on};
use crate::support::tool_timing_adapter::ToolTimingAdapter;

/// A running turn whose provider reports background work, as Claude does.
pub async fn reporting() -> Turn {
    let mut adapter = ToolTimingAdapter::default();
    adapter.reports_background = true;
    running_on(adapter, json!({})).await
}

pub fn tracker(turn: &Turn) -> &BackgroundTaskTracker {
    &turn.facade.server.ctx.core.background_tasks
}

fn seed(id: &str, kind: BackgroundWorkKind, tool_use_id: &str) -> TaskSeed {
    TaskSeed {
        id: id.to_string(),
        kind,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: tool_use_id.to_string(),
        command: format!("make {id}"),
        description: String::new(),
        workflow_name: None,
    }
}

/// Task `id` of `kind`, started by the tool call `tool_use_id`.
pub fn start(turn: &Turn, id: &str, kind: BackgroundWorkKind, tool_use_id: &str, output: String) {
    let seed = seed(id, kind, tool_use_id);
    tracker(turn).start(&turn.facade.chat_id, seed, output);
}

/// A shell its launching call waits on, as a long foreground command is.
pub fn waited_on(turn: &Turn, id: &str) {
    let seed = seed(id, BackgroundWorkKind::Bash, &format!("use-{id}"));
    tracker(turn).start_foreground(&turn.facade.chat_id, seed, String::new());
}

/// A shell whose output is not followed.
pub fn shell(turn: &Turn, id: &str) {
    start(
        turn,
        id,
        BackgroundWorkKind::Bash,
        &format!("use-{id}"),
        String::new(),
    );
}

/// A subagent the turn launched in the background, as task `a1`, with one
/// tool call `child` of its own. Returns the child's session id.
pub fn background_child(turn: &Turn) -> String {
    let child = launch_child(turn, true);
    start(
        turn,
        "a1",
        BackgroundWorkKind::Agent,
        "parent",
        String::new(),
    );
    child
}

/// The same subagent while the turn waits on it.
pub fn foreground_child(turn: &Turn) -> String {
    let child = launch_child(turn, false);
    let seed = seed("a1", BackgroundWorkKind::Agent, "parent");
    tracker(turn).start_foreground(&turn.facade.chat_id, seed, String::new());
    child
}

fn launch_child(turn: &Turn, background: bool) -> String {
    let launch = json!({ "type": "tool_use", "id": "parent", "name": "Task",
        "input": { "prompt": "Watch the build", "description": "Watch the build",
            "subagent_type": "Explore", "run_in_background": background } });
    let call = json!({ "type": "tool_use", "id": "child", "name": "Read",
        "input": { "file_path": "/tmp/build.log" }, "parentToolUseId": "parent" });
    let content = |block: Value| serde_json::from_value::<MessageContent>(block).unwrap();
    let sink = turn.adapter.sink();
    sink.on_message(vec![content(launch)], None);
    sink.on_subagent_child("parent", vec![content(call)]);
    format!("{}/agent/parent", turn.facade.chat_id)
}

/// A permission request for the background child's own tool call.
pub fn child_gate(request_id: &str) -> ControlRequest {
    serde_json::from_value(json!({ "requestId": request_id, "toolName": "Read",
        "toolUseId": "child", "input": { "file_path": "/tmp/build.log" }, "suggestions": [] }))
    .unwrap()
}

/// The provider reports how task `id` ended.
pub fn end(turn: &Turn, id: &str, status: BackgroundTaskStatus) {
    let update = TerminalUpdate {
        status,
        output_path: String::new(),
        summary: format!("{id} is done"),
        usage: None,
    };
    tracker(turn).end(&turn.facade.chat_id, id, update);
}

pub fn update(frame: &Value) -> &Value {
    &frame["params"]["update"]
}

pub fn kind(frame: &Value) -> &str {
    update(frame)["sessionUpdate"].as_str().unwrap_or_default()
}

/// A state whose background lists exactly these terminals.
pub fn lists(terminals: &'static [&'static str]) -> impl Fn(&Value) -> bool {
    move |frame| {
        let listed = terminals
            .iter()
            .map(|id| json!({ "type": "terminal", "terminalId": id }))
            .collect();
        kind(frame) == "state_update" && update(frame)["background"] == Value::Array(listed)
    }
}

/// The frame that finalizes terminal `id`.
pub fn exited(id: &'static str) -> impl Fn(&Value) -> bool {
    move |frame| update(frame)["terminalId"] == id && update(frame).get("exitStatus").is_some()
}

pub fn has_state(state: &'static str) -> impl Fn(&Value) -> bool {
    move |frame| kind(frame) == "state_update" && update(frame)["state"] == state
}

pub fn session(frame: &Value) -> &str {
    frame["params"]["sessionId"].as_str().unwrap_or_default()
}

/// A `state_update` reporting `state` on session `id`.
pub fn state_of<'a>(id: &'a str, state: &'static str) -> impl Fn(&Value) -> bool + 'a {
    move |frame| session(frame) == id && has_state(state)(frame)
}

/// The withdrawal of `gate`.
pub fn withdraws(gate: &Value) -> impl Fn(&Value) -> bool + '_ {
    move |frame| is_withdrawal(frame) && frame["params"]["requestId"] == gate["id"]
}
