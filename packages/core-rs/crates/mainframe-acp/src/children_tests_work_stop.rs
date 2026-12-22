use mainframe_types::acp::tool_call::{ToolCallStatus, ToolKind};
use mainframe_types::background_task::{BackgroundTask, BackgroundTaskStatus, BackgroundWorkKind};
use serde_json::{Value, json};

use super::test_support::*;
use super::tests_work_support::*;
use super::*;
use crate::encoder::EncodedItem;

fn agent(foreground: bool) -> BackgroundTask {
    let mut task = task("t9", BackgroundWorkKind::Agent, "a1");
    task.foreground = foreground;
    task
}

/// What a child's `cancel` names while the task behind it can be stopped.
fn marked() -> Value {
    json!({ "_mainframe.dev": { "backgroundTask": { "taskId": "t9", "kind": "agent" } } })
}

/// A resume without history: the projection learns a background launch the
/// client is never sent, so no launch points at the child.
fn resumed_without_launch() -> ChildProjection {
    let mut input = prompt("Watch the build");
    input["run_in_background"] = json!(true);
    let launch = EncodedItem::ToolCall {
        id: "tool:a1".into(),
        title: "Watch the build".into(),
        kind: ToolKind::Think,
        status: ToolCallStatus::Completed,
        raw_input: input,
        content: Vec::new(),
        meta: Some(json!({ "_mainframe.dev": { "subagent": true, "sourceToolCallId": "a1" } })),
    };
    let mut projection = reporting();
    projection.reset(&[vec![launch]]);
    projection.seed_work(WorkSeed {
        tasks: vec![SeededTask {
            task: agent(false),
            offset: 0,
            output: Vec::new(),
        }],
        lost: false,
    });
    projection
}

/// A launch the turn waits on, whose child is already working.
fn foreground_child(projection: &mut ChildProjection) -> Vec<ScopedUpdate> {
    projection.project(root_state(running()));
    projection.project(launch("a1", prompt("Find it"), None));
    projection.project(child_text("m1", "a1", 1));
    projection.on_work(WorkFact::Running(agent(true)))
}

#[test]
fn a_cancellable_child_names_its_task_when_no_launch_points_at_it() {
    let mut projection = resumed_without_launch();
    let out = projection.project(root_state(running()));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1/agent/a1 session_message",
            "chat-1 subagent_update",
            "chat-1 state_update:running",
        ]
    );
    assert_eq!(wire(&out[3])["capabilities"], json!({ "cancel": {} }));
    assert_eq!(wire(&out[3])["_meta"], marked());
    assert_eq!(
        projection.cancel_target(CHILD, CancelTarget::Session),
        Some("t9".to_string())
    );
    let stopped = ended(agent(false), BackgroundTaskStatus::Stopped);
    let out = projection.on_work(WorkFact::Ended(stopped));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:idle",
            "chat-1/agent/a1 state_update:idle",
            "chat-1 subagent_update",
            "chat-1 state_update:running",
        ]
    );
    assert_eq!(state_of(&out[1])["stopReason"], "cancelled");
    let withdrawn = wire(&out[2]);
    assert_eq!(withdrawn["capabilities"], json!(null));
    assert_eq!(
        withdrawn["_meta"],
        json!({ "_mainframe.dev": null }),
        "the marker goes with the stop"
    );
}

#[test]
fn a_foreground_child_offers_cancel_without_joining_the_background() {
    let mut projection = reporting();
    let out = foreground_child(&mut projection);
    assert_eq!(tags(&out), ["chat-1 subagent_update"]);
    assert_eq!(wire(&out[0])["capabilities"], json!({ "cancel": {} }));
    assert_eq!(wire(&out[0])["_meta"], marked());
    assert_eq!(
        projection.cancel_target(CHILD, CancelTarget::Session),
        Some("t9".to_string())
    );
    let out = projection.project(root_state(running()));
    assert_eq!(background(&out[0]), Some(json!([])));
    let out = projection.on_work(WorkFact::Running(agent(false)));
    let listed = json!([{ "type": "subagent", "sessionId": CHILD }]);
    assert_eq!(tags(&out), ["chat-1 state_update:running"], "moved apart");
    assert_eq!(background(&out[0]), Some(listed));
}

#[test]
fn a_stopped_foreground_child_stays_cancelled_when_its_launch_then_fails() {
    let mut projection = reporting();
    foreground_child(&mut projection);
    let stopped = ended(agent(true), BackgroundTaskStatus::Stopped);
    let out = projection.on_work(WorkFact::Ended(stopped));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:idle",
            "chat-1/agent/a1 state_update:idle",
            "chat-1 subagent_update",
        ]
    );
    assert_eq!(state_of(&out[1])["stopReason"], "cancelled");
    let failed = status("a1", ToolCallStatus::Failed, Some("Interrupted"));
    let out = projection.project(failed);
    assert_eq!(
        tags(&out),
        ["chat-1 tool_call_update"],
        "the stop's end stands"
    );
}

#[test]
fn foreground_work_without_a_child_to_show_it_gets_no_item() {
    let mut projection = reporting();
    projection.project(root_state(running()));
    let mut waited_on = shell("t1", "c1");
    waited_on.foreground = true;
    let out = projection.on_work(WorkFact::Running(waited_on));
    assert_eq!(
        tags(&out),
        Vec::<String>::new(),
        "a shell the turn waits on"
    );
    let out = projection.on_work(WorkFact::Running(agent(true)));
    assert_eq!(tags(&out), Vec::<String>::new(), "no launch names a child");
    assert_eq!(
        projection.cancel_target(ROOT, CancelTarget::ToolCall("task:t9")),
        None
    );
}
