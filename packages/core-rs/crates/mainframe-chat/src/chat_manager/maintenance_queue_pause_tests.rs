use super::super::idle_compaction_tests::fixture;
use super::super::idle_test_session::IdleTestSession;
use super::super::maintenance_queue::wait_tests::finish_turn;
use super::*;

#[tokio::test]
async fn stop_during_maintenance_holds_queue_until_explicit_resume() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    let maintenance = manager.lifecycle.try_claim_maintenance("c").unwrap();
    manager
        .enqueue_maintenance_input("c", "held", None, None)
        .await
        .unwrap();
    manager.interrupt_chat("c").await.unwrap();
    drop(maintenance);
    manager.drain_maintenance_queue("c").await.unwrap();
    assert!(session.sent.lock_recover().is_empty());
    assert_eq!(
        manager.get_queued_for_chat("c")[0].pause_reason.as_deref(),
        Some("Stopped")
    );
    manager
        .send_message("c", "new turn", None, None)
        .await
        .unwrap();
    finish_turn(&session, false);
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(session.sent.lock_recover()[0].0, "new turn");
    assert_eq!(deps.idle_queue_list("c").unwrap().len(), 1);
    manager.resume_maintenance_queue("c").await.unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(session.sent.lock_recover()[1].0, "held");
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
}

#[tokio::test]
async fn waiting_drain_observes_stop_before_dispatch() {
    let (manager, _, session) = fixture(IdleTestSession::new()).await;
    manager
        .enqueue_maintenance_input("c", "held", None, None)
        .await
        .unwrap();
    let lock = manager.handoff_locks.acquire("maintenance:c").await;
    let drain = {
        let manager = manager.clone();
        tokio::spawn(async move { manager.drain_maintenance_queue("c").await })
    };
    tokio::task::yield_now().await;
    manager.interrupt_chat("c").await.unwrap();
    drop(lock);
    drain.await.unwrap().unwrap();
    assert!(session.sent.lock_recover().is_empty());
    assert_eq!(manager.get_queued_for_chat("c").len(), 1);
}

#[tokio::test]
async fn stop_wins_when_dispatch_waits_for_queue_control() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    manager
        .enqueue_maintenance_input("c", "held", None, None)
        .await
        .unwrap();
    let lock = manager.handoff_locks.acquire("queue-control:c").await;
    let mut stop = std::pin::pin!(manager.interrupt_chat("c"));
    let mut drain = std::pin::pin!(manager.drain_maintenance_queue("c"));
    std::future::poll_fn(|cx| {
        assert!(stop.as_mut().poll(cx).is_pending());
        assert!(drain.as_mut().poll(cx).is_pending());
        std::task::Poll::Ready(())
    })
    .await;
    drop(lock);
    let (_, result) = tokio::join!(stop, drain);
    result.unwrap();
    assert!(session.sent.lock_recover().is_empty());
    assert!(
        deps.idle_queue_list("c").unwrap()[0]
            .delivery
            .ready_to_dispatch()
    );
}

#[tokio::test]
async fn resume_keeps_pause_for_a_rejected_head() {
    let (manager, _, session) = fixture(IdleTestSession::new()).await;
    let first = manager
        .enqueue_maintenance_input("c", "first", None, None)
        .await
        .unwrap();
    *session.send_failure.lock_recover() = Some(AdapterError::StdinFull("test".into()));
    assert!(manager.drain_maintenance_queue("c").await.is_err());
    manager.shared.pause_maintenance_queue("c", "Stopped");
    manager.resume_maintenance_queue("c").await.unwrap();
    assert_eq!(
        manager.get_queued_for_chat("c")[0].pause_reason.as_deref(),
        Some("Stopped")
    );
    manager
        .edit_queued_message("c", &first, "first")
        .await
        .unwrap();
    manager.resume_maintenance_queue("c").await.unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(session.sent.lock_recover().len(), 2);
}

#[tokio::test]
async fn resume_keeps_its_control_until_the_provider_is_ready() {
    use std::sync::atomic::Ordering;
    let (manager, _, session) = fixture(IdleTestSession::new()).await;
    manager
        .enqueue_maintenance_input("c", "held", None, None)
        .await
        .unwrap();
    manager.shared.pause_maintenance_queue("c", "Stopped");
    session.ready.store(false, Ordering::SeqCst);
    assert!(manager.resume_maintenance_queue("c").await.is_err());
    assert_eq!(
        manager.get_queued_for_chat("c")[0].pause_reason.as_deref(),
        Some("Stopped")
    );
    session.ready.store(true, Ordering::SeqCst);
    manager.resume_maintenance_queue("c").await.unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();
    assert!(manager.get_queued_for_chat("c").is_empty());
}

#[tokio::test(start_paused = true)]
async fn stop_returns_while_codex_turn_start_reply_is_pending() {
    use std::time::Duration;

    let mut fake = IdleTestSession::new();
    fake.inner.adapter = Some("codex".into());
    fake.send_timeout = Some(Duration::from_secs(30));
    let (manager, deps, session) = fixture(fake).await;
    for message in ["first", "second"] {
        manager
            .enqueue_maintenance_input("c", message, None, None)
            .await
            .unwrap();
    }
    let drain = {
        let manager = manager.clone();
        tokio::spawn(async move { manager.drain_maintenance_queue("c").await })
    };
    session.send_started.notified().await;
    tokio::time::timeout(Duration::from_millis(100), manager.interrupt_chat("c"))
        .await
        .expect("Stop must return before the turn/start timeout")
        .unwrap();
    assert!(!drain.is_finished());
    assert_eq!(
        manager.get_queued_for_chat("c")[1].pause_reason.as_deref(),
        Some("Stopped")
    );
    assert!(drain.await.unwrap().is_err());
    assert_eq!(
        manager.get_queued_for_chat("c")[0].delivery.as_deref(),
        Some("unconfirmed")
    );
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(session.sent.lock_recover().len(), 1);
    assert!(
        deps.idle_queue_list("c").unwrap()[1]
            .delivery
            .ready_to_dispatch()
    );
}

#[tokio::test]
async fn failed_stop_persistence_keeps_the_queue_paused() {
    let (manager, _, _) = fixture(IdleTestSession::new()).await;
    crate::test_support::FAIL_QUEUE_PAUSE.set(true);
    let result = manager.stop_chat("c").await;
    crate::test_support::FAIL_QUEUE_PAUSE.set(false);
    assert!(matches!(result, Err(SendError::Store(_))));
    assert!(manager.shared.queue_input_paused("c", None));
}

#[derive(Default)]
struct QueueSnapshots(Mutex<Vec<Vec<QueuedMessageRef>>>);

impl crate::chat_surface::ChatSurface for QueueSnapshots {
    fn on_chat_surface_event(&self, event: crate::chat_surface::ChatSurfaceEvent) {
        if let crate::chat_surface::ChatSurfaceEvent::QueueChanged { chat_id, refs } = event {
            assert_eq!(chat_id, "c");
            self.0.lock_recover().push(refs);
        }
    }
}

async fn provider_pause_publishes_snapshot(fail_save: bool) {
    let (manager, _, session) = fixture(IdleTestSession::new()).await;
    let message_id = manager
        .enqueue_maintenance_input("c", "held", None, None)
        .await
        .unwrap();
    let snapshots = Arc::new(QueueSnapshots::default());
    manager.event_handler.set_chat_surface(snapshots.clone());
    let sink = session.sink.lock_recover().clone().unwrap();
    crate::test_support::FAIL_QUEUE_PAUSE.set(fail_save);
    for _ in 0..2 {
        sink.on_error(AdapterError::Message("provider error".into()));
    }
    crate::test_support::FAIL_QUEUE_PAUSE.set(false);

    let events = snapshots.0.lock_recover();
    assert_eq!(events.len(), 1);
    assert_eq!(events[0].len(), 1);
    assert_eq!(events[0][0].message_id, message_id);
    assert_eq!(
        events[0][0].pause_reason.as_deref(),
        Some("Error: Provider error")
    );
}

#[tokio::test]
async fn failed_provider_pause_save_publishes_snapshot() {
    provider_pause_publishes_snapshot(true).await;
}

#[tokio::test]
async fn successful_provider_pause_save_publishes_snapshot_once() {
    provider_pause_publishes_snapshot(false).await;
}

#[tokio::test]
async fn force_stopping_codex_immediately_records_temporary_context_loss() {
    use mainframe_types::adapter::InterruptOutcome;
    let mut session = IdleTestSession::new();
    session.inner.adapter = Some("codex".into());
    session.stop_outcome = InterruptOutcome::ForceStopped;
    let (manager, _, _) = fixture(session).await;
    let cell = manager.shared.active("c").unwrap();
    {
        let mut active = cell.lock_recover();
        active.chat.temporary = true;
        active.chat.vendor_session_ephemeral = true;
        active.chat.vendor_session_id = Some("temp-thread".into());
        active.chat.process_state = Some(Some(ProcessState::Working));
    }
    assert_eq!(
        manager.stop_chat("c").await.unwrap(),
        InterruptOutcome::ForceStopped
    );
    let chat = manager.get_chat("c").unwrap();
    assert!(chat.context_lost_at.is_some());
    assert!(chat.vendor_session_id.is_none());
    assert_eq!(chat.process_state, Some(None));
    assert!(
        !manager
            .shared
            .permissions
            .lock_recover()
            .clear_interrupted("c")
    );
}

#[tokio::test]
async fn stop_repairs_stale_working_and_pauses_queue() {
    use mainframe_types::adapter::InterruptOutcome;

    for (adapter, has_session) in [("codex", true), ("codex", false), ("claude", false)] {
        let mut fake = IdleTestSession::new();
        fake.inner.adapter = Some(adapter.into());
        fake.stop_outcome = InterruptOutcome::NothingToStop;
        let (manager, _, _) = fixture(fake).await;
        {
            let cell = manager.shared.active("c").unwrap();
            let mut active = cell.lock_recover();
            if !has_session {
                active.session = None;
            }
            active.chat.process_state = Some(Some(ProcessState::Working));
        }
        manager
            .enqueue_maintenance_input("c", "held", None, None)
            .await
            .unwrap();
        assert_eq!(
            manager.lifecycle.interrupt_chat("c").await.unwrap(),
            InterruptOutcome::NothingToStop
        );
        assert_eq!(
            manager.get_chat("c").unwrap().process_state,
            Some(Some(ProcessState::Idle))
        );
        assert_eq!(
            manager.get_queued_for_chat("c")[0].pause_reason.as_deref(),
            Some("Interrupted")
        );
    }
}

#[path = "maintenance_queue_stale_pause_tests.rs"]
mod stale;
