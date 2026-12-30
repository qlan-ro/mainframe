use super::idle_compaction_tests::fixture;
use super::maintenance_queue::wait_tests::finish_turn;
use super::maintenance_queue_quiescence::tests::{claude, codex, sent, set};
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_types::orchestration::QueuedTaskResult;
use mainframe_types::project_bots::TurnInstructions;

/// The owed task the fixture seeds, as the parent's queue carries it.
pub(in crate::chat_manager) fn task() -> [QueuedTaskResult; 1] {
    [QueuedTaskResult {
        task_id: "task".into(),
        child_chat_id: "child".into(),
    }]
}

#[tokio::test(flavor = "multi_thread")]
async fn task_result_releases_at_parent_turn_end() {
    for test_session in [claude(), codex()] {
        let (manager, deps, session) = fixture(test_session).await;
        manager
            .send_message("c", "first", None, None)
            .await
            .unwrap();
        set(&session, InputQuiescence::Busy);
        manager.send_message("c", "user", None, None).await.unwrap();
        manager
            .enqueue_task_result("c", "result", "Review", &task())
            .await
            .unwrap();
        assert_eq!(manager.get_queued_for_chat("c").len(), 1);
        let chat = manager.get_chat("c").unwrap();
        let outbox = chat.orchestration.agent_outbox.unwrap();
        assert!(outbox[0].system_originated);
        assert_eq!(outbox[0].preview, "Review");
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), ["first"]);
        finish_turn(&session, false);
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), ["first", "result"]);
        assert_eq!(deps.idle_queue_list("c").unwrap()[0].content, "user");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn task_result_releases_promptly_for_an_idle_parent() {
    let briefs = tempfile::tempdir().unwrap();
    for name in ["claude", "codex", "bot", "folders"] {
        let test_session = if name == "codex" { codex() } else { claude() };
        let (manager, deps, session) = fixture(test_session).await;
        if name == "bot" {
            *deps.store.bot.lock_recover() = Some(Ok(reviewer()));
        }
        if name == "folders" {
            let cell = manager.get_active("c").unwrap();
            let chat = &mut cell.lock_recover().chat;
            chat.bound_project_path = Some("/work/site".into());
            chat.input_folders = Some(vec![briefs.path().to_string_lossy().into()]);
        }
        manager
            .enqueue_task_result("c", "result", "Review", &task())
            .await
            .unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        let [text] = sent(&session).try_into().expect(name);
        if matches!(name, "bot" | "folders") {
            assert!(text.starts_with("<mainframe-"), "{name}: {text}");
            assert!(text.ends_with("\n\nresult"), "{name}: {text}");
        } else {
            assert_eq!(text, "result", "{name}");
        }
        assert!(manager.get_queued_for_chat("c").is_empty(), "{name}");
        let chat = manager.get_chat("c").unwrap();
        assert!(chat.orchestration.agent_outbox.is_none(), "{name}");
    }
}

pub(in crate::chat_manager) fn reviewer() -> TurnInstructions {
    TurnInstructions {
        bot_name: "Finch".into(),
        bot: "Review designs.".into(),
        ..TurnInstructions::default()
    }
}

#[tokio::test]
async fn cold_restore_leaves_task_result_dispatchable() {
    let (manager, deps, session) = fixture(claude()).await;
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    manager.shared.merge_idle_history("c", Vec::new()).unwrap();
    assert!(!manager.shared.queue_pauses.contains_key("c"));
    assert_eq!(deps.idle_queue_pause("c").unwrap(), None);
    manager.shared.pause_maintenance_queue("c", "Session ended");
    finish_turn(&session, false);
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["first", "result"]);
}

#[tokio::test(start_paused = true)]
async fn unconfirmed_task_result_holds_prompt_until_stalled() {
    use mainframe_types::orchestration::OutboxDelivery;
    use std::time::Duration;

    let mut fake = claude();
    fake.acknowledge_by_echo = true;
    fake.capture_guard = true;
    let (manager, deps, session) = fixture(fake).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    let delivery = || {
        manager
            .get_chat("c")
            .unwrap()
            .orchestration
            .agent_outbox
            .unwrap()[0]
            .delivery
    };
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));

    manager.send_message("c", "next", None, None).await.unwrap();
    tokio::time::advance(Duration::from_secs(29)).await;
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["result"]);
    assert_eq!(deps.idle_queue_list("c").unwrap()[1].content, "next");
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));

    tokio::time::advance(Duration::from_secs(1)).await;
    tokio::task::yield_now().await;
    assert_eq!(delivery(), Some(OutboxDelivery::Stalled));
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["result", "next"]);
}

#[tokio::test(start_paused = true)]
async fn task_result_stall_retries_after_queue_read_error() {
    use mainframe_types::orchestration::OutboxDelivery;
    use std::time::Duration;

    let mut fake = claude();
    fake.acknowledge_by_echo = true;
    fake.capture_guard = true;
    let (manager, deps, session) = fixture(fake).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    let delivery = || {
        manager
            .get_chat("c")
            .unwrap()
            .orchestration
            .agent_outbox
            .unwrap()[0]
            .delivery
    };
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));

    manager.send_message("c", "next", None, None).await.unwrap();
    tokio::time::advance(Duration::from_secs(29)).await;
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["result"]);
    assert_eq!(deps.idle_queue_list("c").unwrap()[1].content, "next");
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));

    crate::test_support::FAIL_QUEUE_READ.set(true);
    tokio::time::advance(Duration::from_secs(1)).await;
    tokio::task::yield_now().await;
    crate::test_support::FAIL_QUEUE_READ.set(false);
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));
    tokio::time::advance(Duration::from_secs(30)).await;
    tokio::task::yield_now().await;
    assert_eq!(delivery(), Some(OutboxDelivery::Stalled));
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["result", "next"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn task_result_waits_for_native_compaction_and_dispatches_once() {
    let mut fake = claude();
    fake.hold_compact_boundary = true;
    fake.can_steer = true;
    let (manager, deps, session) = fixture(fake).await;
    seed_delegated_launch(&manager);
    let compactor = super::idle_compaction_tests::compactor(&manager);
    let worker = tokio::spawn(async move { compactor.evaluate("c").await });
    tokio::time::timeout(
        std::time::Duration::from_secs(5),
        session.started.notified(),
    )
    .await
    .expect("native compaction started");
    assert!(manager.shared.maintenance.active("c"));
    let active = manager.shared.active("c").unwrap();
    active.lock_recover().chat.process_state = Some(Some(ProcessState::Working));
    let result = "<mainframe-task-result task=\"task\" chat=\"child\" status=\"completed\">\nDone\n</mainframe-task-result>";
    assert!(matches!(
        manager
            .steer_with("c", result, None, Delivery::InputSteer("result"))
            .await,
        Err(SendError::NoActiveTurn(_))
    ));
    active.lock_recover().chat.process_state = Some(Some(ProcessState::Idle));
    manager
        .enqueue_task_result("c", result, "Review", &task())
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    assert!(session.steered.lock_recover().is_empty());
    assert!(sent(&session).is_empty());
    assert_eq!(deps.idle_queue_list("c").unwrap().len(), 1);

    session.finish.notify_one();
    worker.await.unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), [result]);
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
    assert_task_completion_points_to_launch(&manager);
}

fn seed_delegated_launch(manager: &ChatManager) {
    let launch = serde_json::from_value(serde_json::json!({
        "id": "launch-message",
        "chatId": "c",
        "type": "assistant",
        "timestamp": "2026-01-01T00:00:00Z",
        "content": [{
            "type": "tool_use",
            "id": "launch-call",
            "name": "mcp__mainframe__delegate_task",
            "input": {}
        }]
    }))
    .unwrap();
    let reply = serde_json::from_value(serde_json::json!({
        "id": "launch-reply",
        "chatId": "c",
        "type": "tool_result",
        "timestamp": "2026-01-01T00:00:01Z",
        "content": [{
            "type": "tool_result",
            "toolUseId": "launch-call",
            "content": "{\"taskId\":\"task\",\"childChatId\":\"child\"}",
            "isError": false
        }]
    }))
    .unwrap();
    let mut messages = manager.shared.messages.lock_recover();
    messages.append("c", launch);
    messages.append("c", reply);
}

fn assert_task_completion_points_to_launch(manager: &ChatManager) {
    use mainframe_acp::encoder::{EncodedItem, encode_containers};
    use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;

    let raw = manager
        .shared
        .messages
        .lock_recover()
        .get("c")
        .unwrap()
        .clone();
    let display = mainframe_display::display_pipeline::prepare_messages_for_client(&raw, None);
    let encoded = encode_containers(&display, None);
    let stamps: Vec<_> = encoded
        .iter()
        .flatten()
        .filter_map(|item| {
            let meta = match item {
                EncodedItem::Message { meta, .. }
                | EncodedItem::Thought { meta, .. }
                | EncodedItem::ToolCall { meta, .. } => meta.as_ref()?,
            };
            meta.get(MAINFRAME_META_NAMESPACE)?.get("turn")
        })
        .collect();
    let completion = stamps
        .iter()
        .find_map(|stamp| stamp.get("completes"))
        .unwrap();
    assert_eq!(
        completion,
        &serde_json::json!([{"call": "launch-call", "status": "completed"}])
    );
}
