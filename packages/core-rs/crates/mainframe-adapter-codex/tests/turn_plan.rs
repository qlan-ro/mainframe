use crate::common;

use common::Recorder;
use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
use mainframe_types::chat::TodoStatus;
use serde_json::{Value, json};

fn parent() -> CodexSessionState {
    CodexSessionState {
        thread_id: Some("parent".into()),
        ..Default::default()
    }
}

fn plan_update(thread: &str, plan: Value) -> Value {
    json!({ "threadId": thread, "turnId": "turn", "explanation": "Why", "plan": plan })
}

#[test]
fn the_parent_threads_plan_becomes_the_session_step_list() {
    let recorder = Recorder::new();
    let plan = json!([
        { "step": "Read the parser", "status": "completed" },
        { "step": "Fix the bug", "status": "inProgress" },
        { "step": "Add a test", "status": "pending" }
    ]);
    handle_notification(
        "turn/plan/updated",
        &plan_update("parent", plan),
        &recorder.sink(),
        &mut parent(),
    );
    let lists = recorder.0.lock().unwrap().todos.clone();
    let [steps] = lists.as_slice() else {
        panic!("one step list, got {lists:?}");
    };
    let summary: Vec<_> = steps
        .iter()
        .map(|step| (step.content.as_str(), step.status, step.priority))
        .collect();
    assert_eq!(
        summary,
        [
            ("Read the parser", TodoStatus::Completed, None),
            ("Fix the bug", TodoStatus::InProgress, None),
            ("Add a test", TodoStatus::Pending, None),
        ]
    );
}

#[test]
fn an_emptied_plan_clears_the_step_list() {
    let recorder = Recorder::new();
    handle_notification(
        "turn/plan/updated",
        &plan_update("parent", json!([])),
        &recorder.sink(),
        &mut parent(),
    );
    assert_eq!(recorder.0.lock().unwrap().todos, vec![Vec::new()]);
}

#[test]
fn another_threads_plan_never_reaches_the_session() {
    let recorder = Recorder::new();
    let plan = json!([{ "step": "Child work", "status": "pending" }]);
    handle_notification(
        "turn/plan/updated",
        &plan_update("unregistered-child", plan),
        &recorder.sink(),
        &mut parent(),
    );
    assert!(recorder.0.lock().unwrap().todos.is_empty());
}
