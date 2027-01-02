use mainframe_types::chat::ChatStatus;
use mainframe_types::settings::ExecutionMode;
use serde_json::json;

use super::*;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::ports::PendingPermissionView;
use crate::test_support::{FakePort, service_with};

fn setup(
    target: impl FnOnce(&mut ChatView),
) -> (std::sync::Arc<OrchestrationService>, CallCtx, FakePort) {
    let port = FakePort::new();
    let mut caller = port.add_chat("caller");
    caller.working = true;
    port.put(caller);
    let mut chat = port.add_chat("target");
    target(&mut chat);
    port.put(chat);
    let (svc, ctx) = service_with(port.clone(), "caller");
    (svc, ctx, port)
}

async fn send(
    mode: &str,
    target: impl FnOnce(&mut ChatView),
) -> (Result<Value, ToolError>, FakePort) {
    let (svc, ctx, port) = setup(target);
    let args = json!({ "chatId": "target", "message": "hi", "mode": mode });
    (run(&svc, &ctx, args).await, port)
}

fn code(result: &Result<Value, ToolError>) -> Option<ErrorCode> {
    result.as_ref().err().map(|e| e.code)
}

#[test]
fn schema_matches_the_input_struct() {
    let accept = json!({ "chatId": "c", "message": "m", "mode": "queue" });
    assert_eq!(
        schema_properties(&definition().input_schema),
        fixture_keys(&accept)
    );
    assert!(parse_args::<Input>(accept).is_ok());
    assert!(parse_args::<Input>(json!({ "chatId": "c" })).is_err());
    assert!(parse_args::<Input>(json!({ "chatId": "c", "message": "" })).is_err());
    assert!(parse_args::<Input>(json!({ "chatId": "c", "message": "m", "mode": "now" })).is_err());
}

#[tokio::test]
async fn idle_targets_start_now() {
    for mode in ["auto", "queue"] {
        let (result, port) = send(mode, |_| {}).await;
        assert_eq!(result.unwrap()["delivery"], "started");
        let body = &port.lock().sent[0].1;
        assert!(body.contains("kind=\"send\""));
    }
    let (result, port) = send("steer", |_| {}).await;
    assert_eq!(result.unwrap()["delivery"], "started");
    assert_eq!(port.lock().steered.len(), 1);
}

#[tokio::test]
async fn busy_targets_queue_in_the_outbox_or_steer() {
    for mode in ["auto", "queue"] {
        let (result, port) = send(mode, |c| c.working = true).await;
        let out = result.unwrap();
        assert_eq!(out["delivery"], "queued");
        assert!(out["outboxEntryId"].is_string());
        assert!(port.lock().sent.is_empty());
    }
    let gated = |c: &mut ChatView| {
        c.pending_permission = Some(PendingPermissionView {
            tool_name: "Bash".into(),
            summary: String::new(),
        });
    };
    let (result, _) = send("auto", gated).await;
    assert_eq!(result.unwrap()["delivery"], "queued");
    let (result, port) = send("steer", |c| c.working = true).await;
    assert_eq!(result.unwrap()["delivery"], "steered");
    assert_eq!(port.lock().steered.len(), 1);
}

#[tokio::test]
async fn a_steer_the_chat_had_to_queue_says_so() {
    for working in [false, true] {
        let (svc, ctx, port) = setup(|c| c.working = working);
        port.lock().steer_queues = true;
        let args = json!({ "chatId": "target", "message": "hi", "mode": "steer" });
        let result = run(&svc, &ctx, args).await;
        assert_eq!(result.unwrap()["delivery"], "queued", "{working}");
    }
}

#[tokio::test]
async fn steer_on_an_adapter_without_steer_is_refused() {
    let (svc, ctx, port) = setup(|c| c.working = true);
    port.lock().adapters[0].steer = false;
    let args = json!({ "chatId": "target", "message": "hi", "mode": "steer" });
    let result = run(&svc, &ctx, args).await;
    assert_eq!(code(&result), Some(ErrorCode::NotSteerable));
}

#[tokio::test]
async fn ended_side_and_escalated_targets_are_refused() {
    let (result, _) = send("auto", |c| c.status = ChatStatus::Ended).await;
    assert_eq!(code(&result), Some(ErrorCode::ChatNotSendable));
    let (result, _) = send("auto", |c| c.temporary = true).await;
    assert_eq!(code(&result), Some(ErrorCode::ChatNotSendable));
    let (result, _) = send("auto", |c| c.permission_mode = ExecutionMode::Yolo).await;
    assert_eq!(
        code(&result),
        Some(ErrorCode::PermissionModeEscalationDenied)
    );
    let (svc, ctx, _) = setup(|_| {});
    let result = run(&svc, &ctx, json!({ "chatId": "ghost", "message": "hi" })).await;
    assert_eq!(code(&result), Some(ErrorCode::ChatNotFound));
}

#[tokio::test]
async fn an_archived_session_comes_back_takes_the_message_and_reports_again() {
    let (result, port) = send("auto", |c| {
        c.status = ChatStatus::Archived;
        c.created_by_chat_id = Some("caller".into());
    })
    .await;
    let out = result.unwrap();
    assert_eq!(
        (&out["delivery"], &out["reportBack"]),
        (&json!("started"), &json!(true))
    );
    let state = port.lock();
    assert_eq!(state.chats["target"].status, ChatStatus::Active);
    assert_eq!(state.sent.len(), 1);
}

#[tokio::test]
async fn a_refused_message_leaves_the_session_archived() {
    let (result, port) = send("auto", |c| {
        c.status = ChatStatus::Archived;
        c.permission_mode = ExecutionMode::Yolo;
    })
    .await;
    assert_eq!(
        code(&result),
        Some(ErrorCode::PermissionModeEscalationDenied)
    );
    assert_eq!(port.lock().chats["target"].status, ChatStatus::Archived);

    let (svc, ctx, port) = setup(|c| c.status = ChatStatus::Archived);
    port.lock()
        .kept
        .insert("target".into(), "Its folder is gone.".into());
    let result = run(&svc, &ctx, json!({ "chatId": "target", "message": "hi" })).await;
    assert_eq!(result.unwrap_err().message, "Its folder is gone.");
    assert!(port.lock().sent.is_empty());
}

#[tokio::test]
async fn a_chat_in_another_project_reads_as_not_found_not_leaking_its_existence() {
    let (result, _) = send("auto", |c| c.project_id = "other-project".into()).await;
    assert_eq!(code(&result), Some(ErrorCode::ChatNotFound));
}

/// A chat the caller `chat_launch`ed into another project stays reachable:
/// lineage (`created_by_chat_id`) keeps it in scope even though its project
/// differs from the caller's.
#[tokio::test]
async fn a_chat_the_caller_launched_into_another_project_is_still_sendable() {
    let (result, _) = send("auto", |c| {
        c.project_id = "other-project".into();
        c.created_by_chat_id = Some("caller".into());
    })
    .await;
    assert_eq!(result.unwrap()["delivery"], "started");
}

#[tokio::test]
async fn steering_a_chat_that_only_has_held_messages_goes_past_them() {
    let (svc, ctx, port) = setup(|_| {});
    svc.outbox
        .push("target", "x", OutboxKind::Send, "older".into(), "older");
    let args = json!({ "chatId": "target", "message": "hi", "mode": "steer" });
    let result = run(&svc, &ctx, args).await;
    assert_eq!(result.unwrap()["delivery"], "started");
    assert_eq!(port.lock().steered.len(), 1);
    assert_eq!(svc.outbox.list_for("target").len(), 1);
}

#[tokio::test]
async fn a_new_message_retries_the_targets_failed_delivery() {
    let (svc, ctx, port) = setup(|_| {});
    port.lock().send_fails.insert("target".into());
    svc.outbox
        .push("target", "x", OutboxKind::Notice, "first".into(), "first");
    svc.try_flush("target").await;
    port.lock().send_fails.clear();
    let args = json!({ "chatId": "target", "message": "second" });
    assert_eq!(run(&svc, &ctx, args).await.unwrap()["delivery"], "queued");
    svc.try_flush("target").await;
    let sent = port.lock().sent.clone();
    assert_eq!(sent.len(), 2, "{sent:?}");
    assert!(sent[0].1 == "first" && sent[1].1.contains("second"));
}

#[tokio::test]
async fn a_send_after_restart_delivers_the_owed_result_and_the_new_message() {
    use crate::test_fixture::{delegated, finish, fixture};
    use crate::test_support::{announce, service_with_tasks};

    let f = fixture();
    let task = delegated(&f).await;
    finish(&f, &task.child_chat_id, "review complete").await;
    f.port.update("parent", |chat| chat.working = false);
    f.port.add_chat("sender");
    f.port.update("sender", |chat| {
        chat.working = true;
        chat.permission_mode = ExecutionMode::AcceptEdits;
    });
    let (svc, ctx) = service_with_tasks(f.port.clone(), f.tasks, "sender");
    svc.reconcile_boot().await;
    announce(&svc, "parent").await;
    assert_eq!(svc.agent_outbox("parent").len(), 1);

    let args = json!({"chatId": "parent", "message": "next steps"});
    assert_eq!(run(&svc, &ctx, args).await.unwrap()["delivery"], "queued");
    announce(&svc, "parent").await;

    let state = f.port.lock();
    let mut received = state.sent.iter().filter(|(id, _)| id == "parent");
    assert!(received.next().unwrap().1.contains("review complete"));
    assert!(received.next().unwrap().1.contains("next steps"));
    assert!(received.next().is_none());
    assert!(svc.agent_outbox("parent").is_empty());
}
