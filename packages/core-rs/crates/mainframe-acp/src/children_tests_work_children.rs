use mainframe_types::acp::update::StopReason;
use mainframe_types::background_task::{BackgroundTaskStatus, BackgroundWorkKind};
use serde_json::json;

use super::test_support::*;
use super::tests_work_support::*;
use super::*;

fn background_child(projection: &mut ChildProjection) -> Vec<ScopedUpdate> {
    projection.project(root_state(running()));
    let mut input = prompt("Watch the build");
    input["run_in_background"] = json!(true);
    projection.project(launch("a1", input, None));
    projection.on_work(WorkFact::Running(task(
        "t9",
        BackgroundWorkKind::Agent,
        "a1",
    )))
}

#[test]
fn a_background_child_offers_cancel_while_its_task_runs() {
    let mut projection = reporting();
    let out = background_child(&mut projection);
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:running",
            "chat-1/agent/a1 state_update:running",
            "chat-1/agent/a1 session_message",
            "chat-1 tool_call_content_chunk",
            "chat-1 subagent_update",
            "chat-1 state_update:running",
        ]
    );
    assert_eq!(background(&out[1]), Some(json!([])), "its own list");
    assert_eq!(wire(&out[3])["toolCallId"], "tool:a1");
    assert_eq!(
        wire(&out[3])["content"],
        json!({ "type": "session", "sessionId": CHILD }),
        "the launching call points at the child once it is announced"
    );
    assert_eq!(wire(&out[4])["capabilities"], json!({ "cancel": {} }));
    let listed = json!([{ "type": "subagent", "sessionId": CHILD }]);
    assert_eq!(background(&out[5]), Some(listed.clone()));
    assert_eq!(
        projection.cancel_target(CHILD, CancelTarget::Session),
        Some("t9".to_string())
    );
    assert_eq!(projection.cancel_target(ROOT, CancelTarget::Session), None);
    let out = projection.project(root_state(idle(StopReason::EndTurn)));
    assert_eq!(
        tags(&out),
        ["chat-1 state_update:idle"],
        "the root's turn ends while the child works on"
    );
    assert_eq!(background(&out[0]), Some(listed));
}

#[test]
fn a_finished_child_task_ends_the_child_then_drops_it_from_the_list() {
    let mut projection = reporting();
    background_child(&mut projection);
    let done = ended(
        task("t9", BackgroundWorkKind::Agent, "a1"),
        BackgroundTaskStatus::Completed,
    );
    let out = projection.on_work(WorkFact::Ended(done));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:idle",
            "chat-1/agent/a1 state_update:idle",
            "chat-1 subagent_update",
            "chat-1 state_update:running",
        ]
    );
    assert_eq!(state_of(&out[1])["stopReason"], "end_turn");
    assert_eq!(wire(&out[2])["capabilities"], json!(null));
    assert_eq!(background(&out[3]), Some(json!([])));
    assert_eq!(projection.cancel_target(CHILD, CancelTarget::Session), None);
}

#[test]
fn a_child_whose_task_was_lost_goes_unknown_without_an_outcome() {
    let mut projection = reporting();
    background_child(&mut projection);
    let out = projection.on_work(WorkFact::Lost(task("t9", BackgroundWorkKind::Agent, "a1")));
    assert_eq!(
        tags(&out),
        [
            "chat-1 subagent_update:unknown",
            "chat-1/agent/a1 state_update:unknown",
            "chat-1 subagent_update",
            "chat-1 state_update:running",
        ]
    );
    assert_eq!(background(&out[1]), None, "nothing can be reported");
    assert_eq!(wire(&out[2])["capabilities"], json!(null));
    assert_eq!(background(&out[3]), None);
}

#[test]
fn work_with_no_child_to_show_it_is_a_tool_call_mainframe_starts() {
    let mut projection = reporting();
    projection.project(root_state(running()));
    let workflow = task("w1", BackgroundWorkKind::Workflow, "c7");
    let out = projection.on_work(WorkFact::Running(workflow.clone()));
    assert_eq!(
        tags(&out),
        ["chat-1 tool_call_update", "chat-1 state_update:running"]
    );
    let call = wire(&out[0]);
    assert_eq!(call["toolCallId"], "task:w1");
    assert_eq!(call["title"], "work w1");
    assert_eq!(call["status"], "in_progress");
    assert_eq!(
        call["_meta"]["_mainframe.dev"]["backgroundTask"],
        json!({ "taskId": "w1", "kind": "workflow" })
    );
    let listed = json!([{ "type": "tool_call", "toolCallId": "task:w1" }]);
    assert_eq!(background(&out[1]), Some(listed));
    assert_eq!(
        projection.cancel_target(ROOT, CancelTarget::ToolCall("task:w1")),
        Some("w1".to_string())
    );
    let failed = ended(workflow, BackgroundTaskStatus::Failed);
    let out = projection.on_work(WorkFact::Ended(failed));
    assert_eq!(wire(&out[0])["status"], "failed");
    assert_eq!(background(&out[1]), Some(json!([])));
}
