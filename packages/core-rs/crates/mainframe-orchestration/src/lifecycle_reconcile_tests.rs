use mainframe_types::orchestration::{OutboxDelivery, TaskDelivery, TaskStatus};
use mainframe_types::sync::LockExt as _;

use crate::outbox::OutboxKind;
use crate::test_fixture::{delegate, fixture};
use crate::test_support::{FakePort, service_with};

#[tokio::test(start_paused = true)]
async fn reconciles_completion_while_parent_runs_without_child_event() {
    let f = fixture();
    let out = delegate(&f, &f.ctx, "finish while parent works").await;
    let child = out["childChatId"].as_str().unwrap();
    let pump = f.svc.spawn_event_loop();
    f.port.update(child, |c| c.working = false);
    tokio::task::yield_now().await;
    tokio::time::advance(std::time::Duration::from_secs(5)).await;
    tokio::task::yield_now().await;
    pump.abort();

    let task = &f.tasks.all()[0];
    assert_eq!(task.status, TaskStatus::Completed);
    assert_eq!(task.delivery, TaskDelivery::Owed);
}

#[tokio::test]
async fn busy_parent_receives_task_result_once_as_a_steer() {
    let port = FakePort::new();
    let mut parent = port.add_chat("parent");
    parent.working = true;
    port.put(parent);
    let (svc, _) = service_with(port.clone(), "parent");
    svc.outbox.push(
        "parent",
        "child",
        OutboxKind::TaskResult {
            task_id: "task".into(),
        },
        "result".into(),
        "Review",
    );

    svc.try_flush("parent").await;
    assert_eq!(port.lock().steered, [("parent".into(), "result".into())]);
    port.update("parent", |chat| chat.working = false);
    svc.try_flush("parent").await;
    assert!(port.lock().sent.is_empty());
    assert!(svc.outbox.list_for("parent").is_empty());
}

#[tokio::test]
async fn refused_steer_falls_back_to_one_idle_delivery() {
    let f = fixture();
    let task = crate::test_fixture::delegated(&f).await;
    crate::test_fixture::finish(&f, &task.child_chat_id, "result").await;
    assert_eq!(f.port.lock().steer_attempts, 1);
    assert_eq!(f.tasks.find(&task.id).unwrap().delivery, TaskDelivery::Owed);

    f.port.lock().steer_fails = false;
    f.svc.try_flush("parent").await;
    assert_eq!(f.port.lock().steer_attempts, 1);

    f.port.update("parent", |chat| chat.working = false);
    f.svc.try_flush("parent").await;
    f.svc.try_flush("parent").await;
    let port = f.port.lock();
    assert_eq!(port.steer_attempts, 1);
    assert_eq!(port.sent.iter().filter(|(id, _)| id == "parent").count(), 1);
    assert_eq!(
        f.tasks.find(&task.id).unwrap().delivery,
        TaskDelivery::Queued
    );
}

#[tokio::test]
async fn failed_turn_ends_task_even_when_child_has_work_left() {
    use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};

    let f = fixture();
    let task = crate::test_fixture::delegated(&f).await;
    f.port.update("parent", |parent| parent.working = false);
    f.port.update(&task.child_chat_id, |child| {
        child.working = false;
        child.background_work = true;
    });
    f.svc
        .on_event(&DaemonEvent::ChatUpdated {
            chat: crate::test_support::wire_chat(&task.child_chat_id),
            reason: Some(ChatUpdatedReason::Error),
        })
        .await;

    let task = f.tasks.find(&task.id).unwrap();
    assert_eq!(task.status, TaskStatus::Failed);
    assert!(task.error.is_some());
    assert_eq!(task.delivery, TaskDelivery::Queued);
    assert!(
        f.port.lock().sent.iter().any(|(chat, result)| {
            chat == "parent" && result.contains("The task's turn failed.")
        })
    );
}

#[tokio::test]
async fn provider_exit_delivers_its_error_to_the_parent() {
    use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, MessageContentNode};
    use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};

    let f = fixture();
    let task = crate::test_fixture::delegated(&f).await;
    let child = &task.child_chat_id;
    let detail = "The provider process exited before the turn finished.";
    f.port.update("parent", |parent| parent.working = false);
    f.port.update(child, |child| child.working = false);
    f.port.lock().messages.insert(
        child.clone(),
        vec![ChatMessage {
            id: "exit".into(),
            chat_id: child.clone(),
            r#type: ChatMessageType::Error,
            content: vec![MessageContent::Node(MessageContentNode::Error {
                message: detail.into(),
                parent_tool_use_id: None,
            })],
            timestamp: "t".into(),
            metadata: None,
        }],
    );

    f.svc
        .on_event(&DaemonEvent::ChatUpdated {
            chat: crate::test_support::wire_chat(child),
            reason: Some(ChatUpdatedReason::Error),
        })
        .await;

    let saved = f.tasks.find(&task.id).unwrap();
    assert_eq!(saved.status, TaskStatus::Failed);
    assert_eq!(saved.delivery, TaskDelivery::Queued);
    assert!(
        f.port
            .lock()
            .sent
            .iter()
            .any(|(chat, result)| { chat == "parent" && result.contains(detail) })
    );
}

#[tokio::test]
async fn stopping_a_child_delivers_its_partial_reply() {
    let f = fixture();
    f.port.lock().steer_fails = false;
    let task = crate::test_fixture::delegated(&f).await;
    let child = &task.child_chat_id;
    f.port.update(child, |c| c.background_work = true);
    crate::test_fixture::finish(&f, child, "partial reply").await;

    f.svc
        .on_event(&mainframe_types::events::DaemonEvent::ChatUpdated {
            chat: crate::test_support::wire_chat(child),
            reason: Some(mainframe_types::events::ChatUpdatedReason::Interrupted),
        })
        .await;

    assert_eq!(
        f.tasks.find(&task.id).unwrap().status,
        TaskStatus::Interrupted
    );
    assert!(f.port.lock().steered[0].1.contains("partial reply"));
}

#[tokio::test]
async fn retry_delivers_a_stalled_result_to_an_idle_parent() {
    let f = crate::test_fixture::fixture();
    let task = crate::test_fixture::delegated(&f).await;
    f.port.update("parent", |parent| parent.working = false);
    f.port.lock().send_fails.insert("parent".into());
    crate::test_fixture::finish(&f, &task.child_chat_id, "answer").await;
    let entry = f.svc.agent_outbox("parent").remove(0);
    assert_eq!(entry.delivery, Some(OutboxDelivery::Stalled));

    assert_eq!(
        f.svc.retry_task_delivery("parent", &entry.entry_id).await,
        Some(false)
    );
    f.port.lock().send_fails.clear();
    f.svc.outbox.push(
        "parent",
        "sender",
        OutboxKind::Send,
        "queued".into(),
        "queued",
    );
    assert_eq!(
        f.svc.retry_task_delivery("parent", &entry.entry_id).await,
        Some(true)
    );
    let remaining = f.svc.agent_outbox("parent");
    assert_eq!(remaining.len(), 1);
    assert!(!remaining[0].system_originated);
    assert_eq!(
        f.tasks.find(&task.id).unwrap().delivery,
        TaskDelivery::Queued
    );
    assert_eq!(
        f.svc.retry_task_delivery("parent", &entry.entry_id).await,
        None
    );
}

#[tokio::test]
async fn a_task_whose_row_went_with_its_chat_stops_being_reconciled() {
    let f = fixture();
    let task = crate::test_fixture::delegated(&f).await;
    assert!(f.svc.has_tracked_tasks());
    f.tasks.rows.lock_recover().clear();

    f.svc.on_lagged().await;

    assert!(!f.svc.has_tracked_tasks());
    assert!(f.svc.tracked_task(&task.child_chat_id).is_none());
}

#[tokio::test]
async fn queued_prompts_do_not_retry_a_failed_result_on_every_update() {
    use crate::test_fixture::{delegated, finish};
    use crate::test_support::announce;

    let f = fixture();
    let task = delegated(&f).await;
    f.port.update("parent", |chat| chat.queued_only = true);
    f.port.lock().send_fails.insert("parent".into());
    finish(&f, &task.child_chat_id, "answer").await;
    announce(&f.svc, "parent").await;
    assert_eq!(f.port.lock().failed_sends, 1);
    let held = f.svc.agent_outbox("parent");
    assert_eq!(held[0].delivery, Some(OutboxDelivery::Stalled));

    f.port.lock().send_fails.clear();
    f.port.update("parent", |chat| chat.queued_only = false);
    announce(&f.svc, "parent").await;
    f.port.update("parent", |chat| chat.working = false);
    announce(&f.svc, "parent").await;
    assert_eq!(
        f.tasks.find(&task.id).unwrap().delivery,
        TaskDelivery::Queued
    );
}

#[tokio::test]
async fn a_task_that_asked_for_a_key_ends_with_the_turn_after_the_answer() {
    let f = fixture();
    let task = crate::test_fixture::delegated(&f).await;
    let child = &task.child_chat_id;
    let status = || f.tasks.find(&task.id).unwrap().status;
    f.port.update(child, |c| c.awaits_key = true);
    crate::test_fixture::finish(&f, child, "I asked for the key").await;
    assert_eq!(status(), TaskStatus::Waiting);
    f.svc.advance(&task.id, None).await.unwrap();
    assert_eq!(status(), TaskStatus::Waiting);

    f.port.update(child, |c| {
        (c.awaits_key, c.working) = (false, true);
    });
    crate::test_fixture::finish(&f, child, "The tests pass").await;
    let done = f.tasks.find(&task.id).unwrap();
    assert_eq!(done.status, TaskStatus::Completed);
    assert_eq!(done.summary.as_deref(), Some("The tests pass"));
}
