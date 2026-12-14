use super::idle_compaction_tests::{compactor, fixture};
use super::idle_test_session::IdleTestSession;
use super::*;
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_types::sync::LockExt as _;

#[tokio::test(flavor = "multi_thread")]
async fn rejection_survives_history_reload_and_retries_original_uuid() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    let reservation = manager.lifecycle.try_claim_maintenance("c").unwrap();
    manager
        .send_message("c", "keep me", None, None)
        .await
        .unwrap();
    drop(reservation);
    manager
        .enqueue_maintenance_input("c", "next", None, None)
        .await
        .unwrap();
    let original = deps.idle_queue_list("c").unwrap()[0].clone();
    *session.send_failure.lock_recover() = Some(AdapterError::StdinFull("test".into()));
    assert!(manager.drain_maintenance_queue("c").await.is_err());
    let retained = deps.idle_queue_list("c").unwrap();
    assert_eq!(retained.len(), 2);
    assert_eq!(retained[0].uuid, original.uuid);
    assert_eq!(retained[0].prepared_text, original.prepared_text);
    assert_eq!(retained[0].delivery, DeliveryState::Rejected);
    let manager = reload(&manager, deps.clone());
    let history = manager.shared.merge_idle_history("c", Vec::new()).unwrap();
    assert_eq!(history[0].id, original.message.id);
    assert_eq!(
        manager.get_queued_for_chat("c")[0].delivery.as_deref(),
        Some("rejected")
    );
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(session.sent.lock_recover().len(), 1);
    manager
        .edit_queued_message("c", &original.message.id, "keep me", None)
        .await
        .unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();
    super::maintenance_queue::wait_tests::finish_turn(&session, false);
    manager.drain_maintenance_queue("c").await.unwrap();
    let sent = session.sent.lock_recover();
    assert_eq!(sent.len(), 3);
    assert_eq!(sent[1].1.as_deref(), Some(original.uuid.as_str()));
    assert_eq!(sent[1].0, "keep me");
    assert_eq!(sent[2].0, "next");
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn ambiguous_delivery_never_replays_and_cancel_releases_remaining_fifo() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    let reservation = manager.lifecycle.try_claim_maintenance("c").unwrap();
    manager
        .send_message("c", "uncertain", None, None)
        .await
        .unwrap();
    drop(reservation);
    manager
        .enqueue_maintenance_input("c", "next", None, None)
        .await
        .unwrap();
    *session.send_failure.lock_recover() = Some(AdapterError::Timeout("test"));
    assert!(manager.drain_maintenance_queue("c").await.is_err());
    let original = deps.idle_queue_list("c").unwrap()[0].clone();
    assert_eq!(original.delivery, DeliveryState::Unconfirmed);
    let manager = reload(&manager, deps.clone());
    let history = manager.shared.merge_idle_history("c", Vec::new()).unwrap();
    assert_eq!(history[0].id, original.message.id);
    assert_eq!(
        manager.get_queued_for_chat("c")[0].delivery.as_deref(),
        Some("unconfirmed")
    );
    assert!(
        manager
            .edit_queued_message("c", &original.message.id, "retry", None)
            .await
            .is_err()
    );
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(session.sent.lock_recover().len(), 1);
    manager
        .cancel_queued_message("c", &original.message.id)
        .await
        .unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(session.sent.lock_recover()[1].0, "next");
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn crash_during_dispatch_keeps_payload_and_never_auto_replays() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    manager
        .enqueue_maintenance_input("c", "not lost", None, None)
        .await
        .unwrap();
    let input = deps.idle_queue_list("c").unwrap().remove(0);
    session
        .hold_send
        .store(true, std::sync::atomic::Ordering::SeqCst);
    let dispatch = {
        let manager = manager.clone();
        tokio::spawn(async move { manager.drain_maintenance_queue("c").await })
    };
    session.send_started.notified().await;
    dispatch.abort();
    assert!(dispatch.await.unwrap_err().is_cancelled());
    let reloaded = Arc::new(ChatManager::new(deps.clone()));
    reloaded.dispose();
    reloaded.shared.merge_idle_history("c", Vec::new()).unwrap();
    reloaded.drain_maintenance_queue("c").await.unwrap();
    let stored = deps.idle_queue_list("c").unwrap();
    assert_eq!(stored[0].uuid, input.uuid);
    assert_eq!(stored[0].prepared_text, "not lost");
    assert_eq!(
        reloaded.get_queued_for_chat("c")[0].delivery.as_deref(),
        Some("unconfirmed")
    );
    assert_eq!(session.sent.lock_recover().len(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn production_codex_mapper_records_success_anchor_and_enables_idle_claim() {
    use mainframe_adapter_codex::event_mapper::{CodexSessionState, handle_notification};
    let mut fake = IdleTestSession::new();
    fake.inner.adapter = Some("codex".into());
    let (manager, deps, session) = fixture(fake).await;
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    let mut state = CodexSessionState::default();
    for status in ["unknown", "failed", "interrupted", "completed"] {
        manager
            .mark_turn_accepted(&manager.shared.active("c").unwrap(), "c")
            .unwrap();
        handle_notification(
            "turn/started",
            &serde_json::json!({"turn":{"id":"real"}}),
            &sink,
            &mut state,
        );
        handle_notification(
            "turn/completed",
            &serde_json::json!({"turn":{"id":"real","status":status}}),
            &sink,
            &mut state,
        );
        let run = deps.idle_run_get("c").unwrap().unwrap();
        assert_eq!(
            run.completed_ms.is_some(),
            status == "completed",
            "{status}"
        );
    }
    let run = deps.idle_run_get("c").unwrap().unwrap();
    let due = run.completed_ms.unwrap() + 27 * 60_000;
    let mut compactor = compactor(&manager);
    compactor.now = Arc::new(move || due);
    session.finish.notify_one();
    compactor.evaluate("c").await;
    assert_eq!(session.requests.lock_recover().len(), 1);
    assert!(deps.idle_run_get("c").unwrap().unwrap().claim.is_some());
}

#[tokio::test(flavor = "multi_thread")]
async fn rejected_built_in_keeps_original_payload_for_retry() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    let text = "/launch-config argument";
    let command = CommandMeta {
        name: "launch-config".into(),
        args: Some("argument".into()),
    };
    manager
        .enqueue_maintenance_input("c", text, None, Some(Invocation::Builtin(command.clone())))
        .await
        .unwrap();
    let input = deps.idle_queue_list("c").unwrap()[0].clone();
    *session.send_failure.lock_recover() = Some(AdapterError::DeliveryRejected("rejected".into()));
    assert!(manager.drain_maintenance_queue("c").await.is_err());
    let retained = deps.idle_queue_list("c").unwrap().remove(0);
    assert_eq!(retained.uuid, input.uuid);
    assert_eq!(retained.delivery, DeliveryState::Rejected);
    assert_eq!(retained.command.unwrap().args.as_deref(), Some("argument"));
    manager
        .edit_queued_message(
            "c",
            &input.message.id,
            text,
            Some(Invocation::Builtin(command)),
        )
        .await
        .unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();
    let sent = session.sent.lock_recover()[1].0.clone();
    assert!(
        sent.contains("<mainframe-command name=\"launch-config\""),
        "{sent}"
    );
    assert!(sent.contains("The user added:\nargument"), "{sent}");
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_queued_agent_command_an_older_daemon_stored_is_refused_not_run() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    let command = CommandMeta {
        name: "compact".into(),
        args: None,
    };
    manager
        .enqueue_maintenance_input("c", "/compact", None, Some(Invocation::Builtin(command)))
        .await
        .unwrap();
    let mut row = deps.idle_queue_list("c").unwrap().remove(0);
    row.command.as_mut().unwrap().source = "claude".into();
    deps.idle_queue_put("c", &row).unwrap();
    assert!(manager.drain_maintenance_queue("c").await.is_err());
    assert!(session.sent.lock_recover().is_empty());
    let retained = deps.idle_queue_list("c").unwrap().remove(0);
    assert_eq!(retained.delivery, DeliveryState::Rejected);
}

fn reload(manager: &ChatManager, deps: Arc<crate::test_support::FakeDeps>) -> Arc<ChatManager> {
    let reloaded = Arc::new(ChatManager::new(deps));
    reloaded.dispose();
    reloaded
        .shared
        .active_chats
        .insert("c".into(), manager.shared.active("c").unwrap());
    let history = reloaded.shared.merge_idle_history("c", Vec::new()).unwrap();
    reloaded.shared.messages.lock_recover().set("c", history);
    reloaded
}

#[tokio::test(flavor = "multi_thread")]
async fn reserved_send_returns_the_queued_ref_message_id() {
    let (manager, _, _) = fixture(IdleTestSession::new()).await;
    let _reservation = manager.lifecycle.try_claim_maintenance("c").unwrap();
    let queued_id = manager
        .send_message_with_queue_id("c", "reserved input", None, None)
        .await
        .unwrap();
    let refs = manager.get_queued_for_chat("c");
    assert_eq!(refs.len(), 1);
    assert_eq!(queued_id.as_deref(), Some(refs[0].message_id.as_str()));
}

#[tokio::test]
async fn echoed_delivery_is_retained_until_acknowledgement() {
    let mut fake = IdleTestSession::new();
    fake.acknowledge_by_echo = true;
    let (manager, deps, session) = fixture(fake).await;
    manager
        .enqueue_maintenance_input("c", "wait for echo", None, None)
        .await
        .unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();
    let input = deps.idle_queue_list("c").unwrap().remove(0);
    assert_eq!(input.delivery, DeliveryState::Unconfirmed);
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    sink.on_queued_processed(&input.uuid);
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
    assert!(manager.get_queued_for_chat("c").is_empty());
}

#[tokio::test]
async fn reload_drops_interrupted_delivery_already_in_provider_history() {
    let mut fake = IdleTestSession::new();
    fake.acknowledge_by_echo = true;
    let (manager, deps, _) = fixture(fake).await;
    manager
        .enqueue_maintenance_input("c", "accepted before crash", None, None)
        .await
        .unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();
    let input = deps.idle_queue_list("c").unwrap().remove(0);
    let reloaded = reload(&manager, deps.clone());
    let mut accepted = input.message;
    accepted.id = "provider-assigned-item".into();
    accepted.metadata = Some(HashMap::from([(
        "providerInputUuid".into(),
        serde_json::json!(input.uuid),
    )]));
    let history = reloaded
        .shared
        .merge_idle_history("c", vec![accepted])
        .unwrap();
    assert_eq!(history.len(), 1);
    assert!(reloaded.get_queued_for_chat("c").is_empty());
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
}
