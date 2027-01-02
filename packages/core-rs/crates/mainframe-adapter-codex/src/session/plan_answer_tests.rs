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

/// After a restart nothing here knows the plan, but its answer still counts.
#[tokio::test]
async fn feedback_on_a_plan_from_before_this_process_starts_a_planning_turn() {
    let (_, _, _, asked) = planned();
    let (session, _client, mut lines) = connected();
    session.config.lock().unwrap().plan_mode = true;
    let response = answer(&asked, ControlBehavior::Deny, Some("Skip the docs"));
    let revise = session.respond_to_permission(response);
    tokio::pin!(revise);
    let (_, rpc) = next_line(revise.as_mut(), &mut lines).await;
    assert_eq!(rpc["method"], "turn/start");
    assert_eq!(rpc["params"]["input"][0]["text"], "Skip the docs");
}

/// Codex can't change the permissions of a turn that runs, so the turn's own stay reported.
#[tokio::test]
async fn a_running_turn_keeps_reporting_the_mode_it_was_started_in() {
    use mainframe_types::settings::{ExecutionMode, PermissionMode};
    let (session, client, mut lines) = connected();
    session
        .set_permission_mode(ExecutionMode::Yolo)
        .await
        .unwrap();
    let prompt = session.send_message("Go on".into(), Vec::new(), None);
    tokio::pin!(prompt);
    let (_, rpc) = next_line(prompt.as_mut(), &mut lines).await;
    client.test_acknowledge(rpc["id"].as_i64().unwrap());
    prompt.await.unwrap();
    assert_eq!(session.effective_permission_mode(), None);

    session
        .set_permission_mode(ExecutionMode::Default)
        .await
        .unwrap();
    assert_eq!(
        session.effective_permission_mode(),
        Some(PermissionMode::Yolo)
    );

    let handlers = handlers(&session);
    let ended = json!({"threadId":"thread","turn":{"id":"turn","status":"completed"}});
    (handlers.on_notification)(
        "turn/started".into(),
        json!({"threadId":"thread","turn":{"id":"turn"}}),
    );
    (handlers.on_notification)("turn/completed".into(), ended);
    assert_eq!(session.effective_permission_mode(), None);
}

#[tokio::test]
async fn a_planning_turn_reports_the_permissions_it_was_started_with() {
    use mainframe_types::settings::{ExecutionMode::*, PermissionMode};
    for (permissions, plans, reported) in [
        (Yolo, true, None),
        (Default, true, Some(PermissionMode::Yolo)),
        (Yolo, false, Some(PermissionMode::Plan)),
    ] {
        let (session, client, mut lines) = connected();
        session.set_permission_mode(Yolo).await.unwrap();
        session.set_plan_mode(true).await.unwrap();
        let prompt = session.send_message("Plan it".into(), Vec::new(), None);
        tokio::pin!(prompt);
        let (_, rpc) = next_line(prompt.as_mut(), &mut lines).await;
        client.test_acknowledge(rpc["id"].as_i64().unwrap());
        prompt.await.unwrap();

        session.set_permission_mode(permissions).await.unwrap();
        session.set_plan_mode(plans).await.unwrap();

        assert_eq!(session.effective_permission_mode(), reported);
    }
}

#[tokio::test]
async fn a_finished_plan_still_counts_the_helper_and_the_command_that_go_on() {
    let helper = json!({"type": "subAgentActivity", "id": "call", "kind": "started", "agentThreadId": "child"});
    let command = json!({"type": "commandExecution", "id": "dev", "processId": "7", "status": "inProgress", "command": "pnpm dev"});
    let child = |method: &str| {
        let turn = json!({"threadId": "child", "turn": {"id": "c1", "status": "completed"}});
        (method.to_string(), turn)
    };
    let item = |method: &str, item: &serde_json::Value| {
        let params = json!({"threadId": "thread", "turnId": "turn", "item": item});
        (method.to_string(), params)
    };
    for (works, ends) in [
        (
            vec![item("item/completed", &helper), child("turn/started")],
            child("turn/completed"),
        ),
        (
            vec![item("item/started", &command)],
            item("item/completed", &command),
        ),
    ] {
        let (session, _client, _lines) = connected();
        let notify = handlers(&session).on_notification;
        let turn = json!({"threadId": "thread", "turn": {"id": "turn", "status": "completed"}});
        notify("turn/started".into(), turn.clone());
        assert!(!session.works_beside_turn(), "the turn itself");
        for (method, params) in works {
            notify(method, params);
        }
        notify("turn/completed".into(), turn);

        assert!(session.works_beside_turn(), "{ends:?}");
        notify(ends.0, ends.1);
        assert!(!session.works_beside_turn());
    }
}
