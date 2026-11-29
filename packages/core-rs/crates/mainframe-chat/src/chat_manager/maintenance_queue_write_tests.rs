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
    assert!(
        !manager.cancel_queued_message("c", &id).await.unwrap(),
        "its line went out, so it is part of the conversation"
    );
    assert_eq!(manager.get_queued_for_chat("c").len(), 1);
    assert_eq!(sent(&session), ["queued"]);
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
