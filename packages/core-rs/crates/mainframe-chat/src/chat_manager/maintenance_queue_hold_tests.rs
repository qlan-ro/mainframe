use super::*;
use crate::chat_manager::idle_compaction_tests::fixture;
use crate::chat_manager::maintenance_queue::wait_tests::finish_turn;
use crate::chat_manager::maintenance_queue_payload::tests::task;
use crate::chat_manager::maintenance_queue_quiescence::tests::{
    claude, codex, held_codex_prompt, pause_reason, sent, set, settle_tasks, wait_until_sent, wake,
};
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_types::sync::LockExt as _;

async fn advance(seconds: u64) {
    tokio::time::advance(Duration::from_secs(seconds)).await;
    settle_tasks().await;
}

/// A turn runs, a prompt is queued behind it, and the turn's completion never
/// reaches the chat, which stays Working.
async fn queued_behind_a_turn(
    provider: InputQuiescence,
) -> (
    Arc<ChatManager>,
    Arc<crate::chat_manager::idle_test_session::IdleTestSession>,
) {
    let (manager, _deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    set(&session, provider);
    manager
        .send_message_with_queue_id("c", "queued", None, None)
        .await
        .unwrap()
        .expect("queued behind the running turn");
    settle_tasks().await;
    (manager, session)
}

#[tokio::test(start_paused = true)]
async fn a_lost_parent_completion_still_surfaces_the_hold() {
    // The provider went idle, but its turn's completion was lost.
    let (manager, session) = queued_behind_a_turn(InputQuiescence::Quiet).await;
    assert!(manager.held_queue_turn_running("c"));
    advance(35).await;
    assert_eq!(pause_reason(&manager).as_deref(), Some(HELD_REASON));
    assert_eq!(sent(&session), ["first"]);

    let head = manager.get_queued_for_chat("c")[0].message_id.clone();
    manager.send_held_queue_now("c", &head).await.unwrap();
    wait_until_sent(&session, 2).await;
    assert_eq!(sent(&session), ["first", "queued"]);
}

#[tokio::test(start_paused = true)]
async fn a_long_turn_the_provider_still_runs_is_not_surfaced() {
    let (manager, session) = queued_behind_a_turn(InputQuiescence::Busy).await;
    advance(65).await;
    assert_eq!(pause_reason(&manager), None);

    set(&session, InputQuiescence::Quiet);
    finish_turn(&session, false);
    wait_until_sent(&session, 2).await;
    assert_eq!(sent(&session), ["first", "queued"]);
}

#[tokio::test(start_paused = true)]
async fn repeated_holds_of_one_head_keep_one_recheck_loop() {
    let (manager, _session) = held_codex_prompt().await;
    let uuid = manager.shared.deps.idle_queue_list("c").unwrap()[0]
        .uuid
        .clone();
    for _ in 0..2 {
        manager.end_hold("c", &uuid);
        manager.note_hold("c", &uuid, true);
    }
    settle_tasks().await; // every loop armed so far is asleep
    manager.shared.hold_rechecks.store(0, Ordering::SeqCst);
    advance(10).await;
    assert_eq!(manager.shared.hold_rechecks.load(Ordering::SeqCst), 1);
}

/// A result the provider refused waits for its own retry, ahead of the prompt.
#[tokio::test(start_paused = true)]
async fn a_rejected_result_ahead_of_a_prompt_does_not_hide_its_hold() {
    let (manager, deps, session) = fixture(codex()).await;
    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    let mut result = deps.idle_queue_list("c").unwrap().remove(0);
    result.set_delivery(DeliveryState::Rejected);
    deps.idle_queue_replace("c", &result.uuid, &result).unwrap();
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    set(&session, InputQuiescence::Busy);
    manager
        .send_message_with_queue_id("c", "held", None, None)
        .await
        .unwrap()
        .expect("queued while the child works");
    manager.drain_scheduled_queue("c").await.unwrap();
    settle_tasks().await;
    advance(35).await;
    assert_eq!(pause_reason(&manager).as_deref(), Some(HELD_REASON));

    let head = manager.get_queued_for_chat("c")[0].message_id.clone();
    manager.send_held_queue_now("c", &head).await.unwrap();
    wait_until_sent(&session, 1).await;
    assert_eq!(sent(&session), ["held"]);
}

#[tokio::test(start_paused = true)]
async fn resume_after_a_pause_still_waits_for_quiescence() {
    let (manager, _deps, session) = fixture(codex()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .enqueue_maintenance_input("c", "queued", None, None)
        .await
        .unwrap();
    assert!(manager.shared.pause_maintenance_queue("c", "Stopped"));
    set(&session, InputQuiescence::Busy);
    manager.resume_maintenance_queue("c").await.unwrap();
    settle_tasks().await;
    assert!(sent(&session).is_empty(), "Resume must not steer");
    assert_eq!(pause_reason(&manager), None);

    set(&session, InputQuiescence::Quiet);
    wake(&session);
    wait_until_sent(&session, 1).await;
    assert_eq!(sent(&session), ["queued"]);
}

#[tokio::test(start_paused = true)]
async fn send_now_checks_for_a_pause_under_the_write_gate() {
    let (manager, session) = held_codex_prompt().await;
    advance(35).await;
    let head = manager.get_queued_for_chat("c")[0].message_id.clone();
    // A provider callback installs a pause just before the click takes the
    // write gate.
    *manager.shared.before_send_now_gate.lock_recover() = Some(Box::new(|shared| {
        assert!(shared.pause_maintenance_queue("c", "Provider unavailable"));
    }));
    let result = manager.send_held_queue_now("c", &head).await;
    assert!(matches!(result, Err(SendError::SendNowStale)), "{result:?}");
    let uuid = manager.shared.deps.idle_queue_list("c").unwrap()[0]
        .uuid
        .clone();
    assert!(!manager.shared.release_forced("c", &uuid));
    advance(1).await;
    assert!(sent(&session).is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_pause_drops_an_unused_send_now_so_resume_still_waits() {
    let (manager, session) = held_codex_prompt().await;
    advance(35).await;
    let head = manager.get_queued_for_chat("c")[0].message_id.clone();
    manager.send_held_queue_now("c", &head).await.unwrap();
    // Stop lands before the drain uses the release.
    assert!(manager.shared.pause_maintenance_queue("c", "Stopped"));
    settle_tasks().await;
    assert!(sent(&session).is_empty());
    manager.resume_maintenance_queue("c").await.unwrap();
    advance(1).await;
    assert!(
        sent(&session).is_empty(),
        "Resume after Stop waits for quiescence, even after a Send now"
    );
    set(&session, InputQuiescence::Quiet);
    wake(&session);
    wait_until_sent(&session, 1).await;
    assert_eq!(sent(&session), ["held"]);
}

#[path = "hold_read_failure_tests.rs"]
mod hold_read_failure_tests;
