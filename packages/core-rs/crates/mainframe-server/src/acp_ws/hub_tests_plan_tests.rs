//! Plans fanned out as standard `plan_update`/`plan_removed` updates: the
//! session's step list and a plan-mode proposal beside its gate.

use mainframe_types::chat::{TodoItem, TodoStatus};
use serde_json::json;

use super::*;

fn todos(chat_id: &str, steps: &[(&str, TodoStatus)]) -> ChatSurfaceEvent {
    ChatSurfaceEvent::TodosChanged {
        chat_id: chat_id.into(),
        todos: steps
            .iter()
            .map(|(content, status)| TodoItem {
                content: (*content).into(),
                status: *status,
                active_form: (*content).into(),
                priority: None,
            })
            .collect(),
    }
}

fn plan_request(request_id: &str) -> ControlRequest {
    let mut request = control_request(request_id);
    request.tool_name = "ExitPlanMode".into();
    request
        .input
        .insert("plan".into(), json!("## Plan\n1. Ship"));
    request
}

fn updates(frames: &[Value]) -> Vec<Value> {
    frames
        .iter()
        .map(|frame| frame["params"]["update"].clone())
        .collect()
}

#[tokio::test]
async fn the_step_list_reaches_only_its_session_and_an_emptied_list_is_removed() {
    let hub = hub();
    let (_a, conn_a, mut rx_a) = hub.register("mock-cli".into());
    let (_b, conn_b, mut rx_b) = hub.register("mock-cli".into());
    hub.attach(&conn_a, "chat-1");
    hub.attach(&conn_b, "chat-2");

    hub.on_chat_surface_event(todos(
        "chat-1",
        &[
            ("Read", TodoStatus::Completed),
            ("Edit", TodoStatus::InProgress),
        ],
    ));
    hub.on_chat_surface_event(todos("chat-1", &[]));

    assert_eq!(
        updates(&drain(&mut rx_a)),
        vec![
            json!({"sessionUpdate": "plan_update", "plan": {
            "type": "items", "planId": "todos", "entries": [
                {"content": "Read", "priority": "medium", "status": "completed"},
                {"content": "Edit", "priority": "medium", "status": "in_progress"},
            ]}}),
            json!({"sessionUpdate": "plan_removed", "planId": "todos"}),
        ]
    );
    assert!(
        drain(&mut rx_b).is_empty(),
        "another session never sees the plan"
    );
}

#[tokio::test]
async fn a_proposal_precedes_its_gate_leaves_it_open_and_goes_when_it_settles() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".into());
    hub.attach(&conn, "chat-1");

    hub.on_chat_surface_event(ChatSurfaceEvent::GateRaised {
        chat_id: "chat-1".into(),
        request: plan_request("req-7"),
        background: false,
    });
    let raised = drain(&mut rx);
    assert_eq!(raised.len(), 2);
    assert_eq!(
        raised[0]["params"]["update"],
        json!({"sessionUpdate": "plan_update", "plan": {
            "type": "markdown", "planId": "plan-proposal-req-7", "content": "## Plan\n1. Ship"}})
    );
    assert_eq!(raised[1]["method"], "session/request_permission");
    assert!(
        conn.peek_gate("gate-req-7").is_some(),
        "the plan answers nothing"
    );
    assert!(!hub.is_gate_resolved("chat-1", "req-7"));

    for _ in 0..2 {
        hub.on_chat_surface_event(ChatSurfaceEvent::GateResolved {
            chat_id: "chat-1".into(),
            request_id: "req-7".into(),
        });
    }
    let settled = drain(&mut rx);
    assert_eq!(
        settled.len(),
        2,
        "one withdrawal per settled gate: {settled:?}"
    );
    assert_eq!(settled[0]["method"], "$/cancel_request");
    assert_eq!(
        settled[1]["params"]["update"],
        json!({"sessionUpdate": "plan_removed", "planId": "plan-proposal-req-7"})
    );
}

#[tokio::test]
async fn a_step_list_change_during_the_resume_await_follows_the_reply() {
    let hub = hub();
    let (_id, conn, mut rx) = hub.register("mock-cli".into());
    hub.begin_resume(&conn, "chat-1");
    hub.on_chat_surface_event(todos("chat-1", &[("Edit", TodoStatus::Pending)]));
    assert!(drain(&mut rx).is_empty(), "nothing overtakes the replay");

    hub.reset_session(&conn, "chat-1", seed(&[], &reply(1)), replay_marker);

    let frames = drain(&mut rx);
    assert_eq!(
        frames.len(),
        3,
        "replay, reply, then the newer plan: {frames:?}"
    );
    assert_eq!(frames[1]["id"], json!(1));
    assert_eq!(
        frames[2]["params"]["update"]["sessionUpdate"],
        "plan_update"
    );
    assert_eq!(
        frames[2]["params"]["update"]["plan"]["entries"][0]["content"],
        "Edit"
    );
}
