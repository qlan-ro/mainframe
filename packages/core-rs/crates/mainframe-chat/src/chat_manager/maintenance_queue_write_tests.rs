//! The final check and Cancel / Send now never interleave with a write.
use super::*;
use crate::chat_manager::idle_compaction_tests::fixture;
use crate::chat_manager::idle_test_session::{IdleTestSession, attempt_write, write_through};
use crate::chat_manager::maintenance_queue_quiescence::tests::{
    claude, held_codex_prompt, sent, settle_tasks, take_guard,
};
use mainframe_adapter_api::adapter::FirstWrite;
use std::time::Duration;

/// A queued prompt the drain released; its line waits for the writer.
async fn released() -> (Arc<ChatManager>, Arc<IdleTestSession>, String) {
    let mut fake = claude();
    fake.capture_guard = true;
    fake.acknowledge_by_echo = true;
    let (manager, _deps, session) = fixture(fake).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    let id = manager
        .enqueue_maintenance_input("c", "queued", None, None)
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    (manager, session, id)
}

#[tokio::test]
async fn failed_pause_save_blocks_a_prompt_waiting_for_stdin() {
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(attempt_write(
        &mut guard,
        InputQuiescence::Quiet,
        FirstWrite::Full
    ));

    crate::test_support::FAIL_QUEUE_PAUSE.set(true);
    let result = manager.shared.persist_queue_pause("c", "Stopped");
    crate::test_support::FAIL_QUEUE_PAUSE.set(false);

    assert!(result.changed);
    assert!(matches!(result.save_result, Err(SendError::Store(_))));
    assert!(!write_through(&mut guard, InputQuiescence::Quiet));
    assert_eq!(delivery(&manager, &id), Some(DeliveryState::Pending));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_cancel_before_the_final_check_is_never_written() {
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(manager.cancel_queued_message("c", &id).await.unwrap());
    assert!(
        !write_through(&mut guard, InputQuiescence::Quiet),
        "a cancelled prompt must not be written"
    );
    assert!(manager.get_queued_for_chat("c").is_empty());
    assert!(!manager.held_queue_turn_running("c"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_cancel_after_the_final_check_reports_the_prompt_sent() {
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(write_through(&mut guard, InputQuiescence::Quiet));
    assert_eq!(
        manager
            .cancel_queued_message_outcome("c", &id)
            .await
            .unwrap(),
        QueuedCancel::Sent,
        "its line went out, so it is part of the conversation"
    );
    assert_eq!(manager.get_queued_for_chat("c").len(), 1);
    assert_eq!(sent(&session), ["queued"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_remove_of_a_message_no_longer_queued_is_not_reported_sent() {
    let (manager, _session, _id) = released().await;
    assert_eq!(
        manager
            .cancel_queued_message_outcome("c", "no-such-message")
            .await
            .unwrap(),
        QueuedCancel::NotFound
    );
}

fn delivery(manager: &ChatManager, id: &str) -> Option<DeliveryState> {
    manager
        .shared
        .deps
        .idle_queue_list("c")
        .unwrap()
        .into_iter()
        .find(|row| row.message.id == id)
        .map(|row| row.delivery)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_full_pipe_records_nothing_so_a_cancel_meanwhile_wins() {
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(attempt_write(
        &mut guard,
        InputQuiescence::Quiet,
        FirstWrite::Full
    ));
    assert!(
        manager.cancel_queued_message("c", &id).await.unwrap(),
        "no byte went out, so the prompt can still be taken back"
    );
    assert!(
        !write_through(&mut guard, InputQuiescence::Quiet),
        "once the pipe has room, the cancelled prompt is not written"
    );
    assert!(manager.get_queued_for_chat("c").is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_write_puts_the_prompt_back_to_pending() {
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(attempt_write(
        &mut guard,
        InputQuiescence::Quiet,
        FirstWrite::Failed
    ));
    assert_eq!(delivery(&manager, &id), Some(DeliveryState::Pending));
    assert!(
        manager.cancel_queued_message("c", &id).await.unwrap(),
        "an unwritten prompt is not reported sent"
    );
}

/// A busy database must never delay a provider event: the final check runs
/// under the provider's event lock, so it reads memory only, and the
/// Pending update after a refused check or a failed write waits until the
/// lock is released. `attempt_write` holds the lock over `admit` the way an
/// adapter does, and the fake store panics on any call made under it.
#[tokio::test(flavor = "multi_thread")]
async fn the_final_check_makes_no_storage_call_under_the_provider_lock() {
    // Refused: the provider is busy, so the row goes back to Pending.
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(!write_through(&mut guard, InputQuiescence::Busy));
    assert_eq!(delivery(&manager, &id), Some(DeliveryState::Pending));

    // Failed write: back to Pending too.
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(attempt_write(
        &mut guard,
        InputQuiescence::Quiet,
        FirstWrite::Failed
    ));
    assert_eq!(delivery(&manager, &id), Some(DeliveryState::Pending));

    // Paused: refused without a drain.
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(manager.shared.pause_maintenance_queue("c", "Stopped"));
    assert!(!write_through(&mut guard, InputQuiescence::Quiet));
    assert_eq!(delivery(&manager, &id), Some(DeliveryState::Pending));

    // Full pipe, then accepted: written, and a Cancel reports it sent.
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    assert!(attempt_write(
        &mut guard,
        InputQuiescence::Quiet,
        FirstWrite::Full
    ));
    assert!(write_through(&mut guard, InputQuiescence::Quiet));
    assert!(!manager.cancel_queued_message("c", &id).await.unwrap());
}

async fn advance(seconds: u64) {
    tokio::time::advance(Duration::from_secs(seconds)).await;
    settle_tasks().await;
}

#[tokio::test(start_paused = true)]
async fn a_stale_send_now_after_the_head_changed_releases_nothing() {
    let (manager, session) = held_codex_prompt().await;
    manager
        .send_message_with_queue_id("c", "second", None, None)
        .await
        .unwrap()
        .expect("queued behind the held prompt");
    advance(35).await;
    let clicked = manager.get_queued_for_chat("c")[0].message_id.clone();
    assert!(manager.shared.surfaced_hold("c").is_some());

    // Before the click reaches the daemon, the clicked row leaves the queue
    // and the next row's own hold surfaces.
    assert!(manager.cancel_queued_message("c", &clicked).await.unwrap());
    settle_tasks().await;
    advance(35).await;
    assert!(manager.shared.surfaced_hold("c").is_some());
    let err = manager
        .send_held_queue_now("c", &clicked)
        .await
        .unwrap_err();
    assert!(matches!(err, SendError::SendNowStale), "{err:?}");
    advance(1).await;
    assert!(sent(&session).is_empty(), "the other row stays held");

    // A click on the row the hold is about still sends it.
    let head = manager.get_queued_for_chat("c")[0].message_id.clone();
    manager.send_held_queue_now("c", &head).await.unwrap();
    advance(1).await;
    assert_eq!(sent(&session), ["second"]);
}

/// A writer that lost its first byte to the timeout stalls after the gate:
/// the timeout persists Rejected and the user edits and retries the row
/// before the writer's Pending update runs. That stale update must leave the
/// edit, and the retry's dispatch attempt and echo, untouched.
#[tokio::test(flavor = "multi_thread")]
async fn a_stale_unwritten_update_never_overwrites_a_later_edit() {
    let (manager, session, id) = released().await;
    let mut stale = take_guard(&session).await;
    {
        let _provider_lock = crate::test_support::forbid_storage();
        stale.admit(InputQuiescence::Quiet, &mut || FirstWrite::Failed);
    }
    // The timeout's failure path: disarm, then persist Rejected.
    let mut row = manager.shared.deps.idle_queue_list("c").unwrap().remove(0);
    manager.disarm_queue_write("c", &row.uuid);
    row.set_delivery(DeliveryState::Rejected);
    manager.shared.deps.idle_queue_put("c", &row).unwrap();
    manager
        .edit_queued_message("c", &id, "edited")
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    let _retry = take_guard(&session).await;

    stale.released();

    let row = manager.shared.deps.idle_queue_list("c").unwrap().remove(0);
    assert_eq!(row.content, "edited", "the user's edit survives");
    assert_eq!(row.prepared_text, "edited");
    assert_eq!(
        row.delivery,
        DeliveryState::Unconfirmed,
        "the retry stays in flight"
    );
    assert!(
        manager
            .shared
            .active_queue_echoes
            .get("c")
            .is_some_and(|echo| echo.uuid == row.uuid),
        "the retry's echo is kept"
    );
}

#[tokio::test]
async fn partial_write_cancel_has_unknown_outcome() {
    let (manager, session, id) = released().await;
    let mut guard = take_guard(&session).await;
    guard.admit(InputQuiescence::Quiet, &mut || FirstWrite::Accepted);
    assert_eq!(
        manager
            .cancel_queued_message_outcome("c", &id)
            .await
            .unwrap(),
        QueuedCancel::Unknown
    );
    assert_eq!(manager.get_queued_for_chat("c").len(), 1);
}

#[tokio::test]
async fn put_back_keeps_a_newer_attempts_delivery_label() {
    let (manager, _, _) = released().await;
    let input = manager.shared.deps.idle_queue_list("c").unwrap().remove(0);
    {
        let mut refs = manager.shared.queued_refs.lock_recover();
        refs[0].attempt = Some("newer".into());
        refs[0].delivery = Some("rejected".into());
    }
    assert!(manager.retain_unwritten("c", input));
    assert_eq!(
        manager.get_queued_for_chat("c")[0].delivery.as_deref(),
        Some("rejected")
    );
}
