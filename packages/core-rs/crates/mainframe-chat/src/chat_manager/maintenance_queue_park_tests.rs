use super::super::idle_compaction_tests::fixture;
use super::super::idle_test_session::{IdleTestSession, write_through};
use super::super::maintenance_queue::wait_tests::finish_turn;
use super::super::maintenance_queue_hold::HELD_REASON;
use super::super::maintenance_queue_quiescence::tests::{
    claude, sent, set, settle_tasks, wait_until_sent,
};
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_db::idle_compaction_queue::DeliveryState;
use std::time::Duration;

fn reasons(manager: &ChatManager) -> Vec<Option<String>> {
    let rows = manager.get_queued_for_chat("c").into_iter();
    rows.map(|row| row.pause_reason).collect()
}

fn paused(reason: &str) -> Option<String> {
    Some(reason.to_owned())
}

/// Parked as its line waited in the writer: the writer sends none of it,
/// and the next prompt goes out in its place.
#[tokio::test]
async fn a_prompt_parked_before_its_write_never_goes_out() {
    let mut fake = IdleTestSession::new();
    fake.capture_guard = true;
    fake.acknowledge_by_echo = true;
    let (manager, _, session) = fixture(fake).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    let first = manager.enqueue_maintenance_input("c", "first", None, None);
    let first = first.await.unwrap();
    let second = manager.enqueue_maintenance_input("c", "second", None, None);
    second.await.unwrap();
    manager.drain_maintenance_queue("c").await.unwrap();

    manager.park_prompt("c", &first).await.unwrap();
    let mut guard = session.write_guard.lock_recover().take().unwrap();
    assert!(!write_through(&mut guard, InputQuiescence::Quiet));
    drop(guard);
    let parked = &manager.get_queued_for_chat("c")[0];
    assert_eq!(parked.delivery, None, "it never went out");
    assert_eq!(reasons(&manager), [paused(STOPPED), None]);
    finish_turn(&session, false);
    wait_until_sent(&session, 2).await;
    assert_eq!(sent(&session)[1], "second");
}

/// A parked head leaves the prompt behind it its turn hold, which still
/// surfaces once the turn's end is lost.
#[tokio::test(start_paused = true)]
async fn a_parked_head_leaves_the_next_prompt_its_turn_hold() {
    let (manager, _deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    set(&session, InputQuiescence::Quiet);
    let queue = |text| manager.send_message_with_queue_id("c", text, None, None);
    let parked = queue("parked")
        .await
        .unwrap()
        .expect("queued behind the turn");
    manager.park_prompt("c", &parked).await.unwrap();
    queue("queued")
        .await
        .unwrap()
        .expect("queued behind the turn");
    settle_tasks().await;

    tokio::time::advance(Duration::from_secs(35)).await;
    settle_tasks().await;
    assert_eq!(reasons(&manager), [paused(STOPPED), paused(HELD_REASON)]);
    let head = manager.get_queued_for_chat("c")[1].message_id.clone();
    manager.send_held_queue_now("c", &head).await.unwrap();
    wait_until_sent(&session, 2).await;
    assert_eq!(sent(&session), ["first", "queued"]);
}

/// After a restart a parked prompt still reads as stopped and sets off no
/// pause of its own; a pending prompt behind it still does.
#[tokio::test]
async fn a_restart_keeps_a_parked_prompt_stopped() {
    for behind in [None, Some("pending")] {
        let (manager, deps, _) = fixture(IdleTestSession::new()).await;
        let parked = manager.enqueue_maintenance_input("c", "parked", None, None);
        let parked = parked.await.unwrap();
        if let Some(text) = behind {
            let pending = manager.enqueue_maintenance_input("c", text, None, None);
            pending.await.unwrap();
        }
        manager.park_prompt("c", &parked).await.unwrap();

        let reloaded = ChatManager::new(deps);
        reloaded.shared.merge_idle_history("c", Vec::new()).unwrap();
        let mut expected = vec![paused(STOPPED)];
        expected.extend(behind.map(|_| paused("Session ended")));
        assert_eq!(reasons(&reloaded), expected, "{behind:?}");
    }
}

/// The write before it may have gone out, so the queue stands still: the steer
/// behind it has to show as a row, with its Resume.
#[tokio::test]
async fn a_restart_shows_a_steer_held_behind_an_unconfirmed_prompt() {
    let (manager, deps, _) = fixture(IdleTestSession::new()).await;
    for text in ["sent", "steer"] {
        let queued = manager.enqueue_maintenance_input("c", text, None, None);
        queued.await.unwrap();
    }
    let mut rows = deps.idle_queue_list("c").unwrap();
    rows[0].set_delivery(DeliveryState::Unconfirmed);
    rows[1].steered = true;
    for row in &rows {
        deps.idle_queue_replace("c", &row.uuid, row).unwrap();
    }

    let reloaded = ChatManager::new(deps);
    reloaded.shared.merge_idle_history("c", Vec::new()).unwrap();
    let steer = &reloaded.get_queued_for_chat("c")[1];
    assert_eq!(steer.steered, None);
    assert_eq!(steer.pause_reason, paused("Session ended"));
}
