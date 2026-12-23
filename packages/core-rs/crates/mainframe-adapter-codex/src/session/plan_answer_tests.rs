use super::test_support::{Drawn, connected, handlers, next_line};
use super::*;
use mainframe_types::adapter::ControlBehavior;

type Lines = tokio::sync::mpsc::Receiver<Vec<u8>>;

/// A session in plan mode whose turn ended with a plan, and what it drew.
fn planned() -> (CodexSession, Arc<JsonRpcClient>, Lines, Arc<Drawn>) {
    let (session, client, lines) = connected();
    session.config.lock().unwrap().plan_mode = true;
    let sink = Arc::new(Drawn::default());
    *session.sink.lock().unwrap() = sink.clone();
    let handlers = handlers(&session);
    let plan = json!({"type":"plan","id":"plan","text":"1. Fix it"});
    for (method, params) in [
        (
            "turn/started",
            json!({"threadId":"thread","turn":{"id":"turn"}}),
        ),
        (
            "item/completed",
            json!({"threadId":"thread","turnId":"turn","item":plan}),
        ),
        (
            "turn/completed",
            json!({"threadId":"thread","turn":{"id":"turn","status":"completed"}}),
        ),
    ] {
        (handlers.on_notification)(method.into(), params);
    }
    (session, client, lines, sink)
}

fn answer(sink: &Drawn, behavior: ControlBehavior, message: Option<&str>) -> ControlResponse {
    let permissions = sink.permissions.lock().unwrap();
    ControlResponse {
        request_id: permissions[0].request_id.clone(),
        tool_use_id: permissions[0].tool_use_id.clone(),
        tool_name: Some("ExitPlanMode".into()),
        behavior,
        updated_input: None,
        question_answers: None,
        updated_permissions: None,
        message: message.map(str::to_owned),
        execution_mode: None,
        clear_context: None,
        scope: None,
    }
}

#[tokio::test]
async fn feedback_on_a_finished_plan_starts_another_planning_turn() {
    let (session, _client, mut lines, sink) = planned();
    let response = answer(&sink, ControlBehavior::Deny, Some("Skip the docs"));
    let revise = session.respond_to_permission(response);
    tokio::pin!(revise);
    let (_, rpc) = next_line(revise.as_mut(), &mut lines).await;
    assert_eq!(rpc["method"], "turn/start");
    assert_eq!(rpc["params"]["input"][0]["text"], "Skip the docs");
    assert_eq!(rpc["params"]["collaborationMode"]["mode"], "plan");
}

#[tokio::test]
async fn only_an_approved_plan_ends_plan_mode_and_a_new_prompt_withdraws_an_open_card() {
    for (behavior, mode) in [
        (Some(ControlBehavior::Allow), "default"),
        (Some(ControlBehavior::Deny), "plan"),
        (None, "plan"),
    ] {
        let (session, client, mut lines, sink) = planned();
        if let Some(behavior) = behavior {
            let response = answer(&sink, behavior, None);
            session.respond_to_permission(response).await.unwrap();
        }
        let prompt = session.send_message("Go on".into(), Vec::new(), None);
        tokio::pin!(prompt);
        let (_, rpc) = next_line(prompt.as_mut(), &mut lines).await;
        assert_eq!(rpc["params"]["collaborationMode"]["mode"], mode);
        client.test_acknowledge(rpc["id"].as_i64().unwrap());
        prompt.await.unwrap();
        let open = sink.permissions.lock().unwrap().len();
        assert_eq!(open == 0, behavior.is_none(), "{behavior:?}");
    }
}
