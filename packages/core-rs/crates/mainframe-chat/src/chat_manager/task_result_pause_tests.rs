use super::idle_compaction_tests::fixture;
use super::maintenance_queue::wait_tests::finish_turn;
use super::maintenance_queue_payload::tests::task;
use super::maintenance_queue_quiescence::tests::{claude, sent};
use super::*;
use crate::test_support::FakeDeps;
use std::time::Duration;

/// The fixture task's `delegated_tasks.delivery`.
pub(in crate::chat_manager) fn delivery(deps: &FakeDeps) -> String {
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(|d| {
        let sql = "SELECT delivery FROM delegated_tasks WHERE id='task'";
        Ok(d.connection().query_row(sql, [], |row| row.get(0))?)
    })
    .unwrap()
}

pub(in crate::chat_manager) async fn eventually(what: &str, done: impl Fn() -> bool) {
    tokio::time::timeout(Duration::from_secs(2), async {
        while !done() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap_or_else(|_| panic!("{what}"));
}

#[tokio::test(flavor = "multi_thread")]
async fn idle_parent_receives_task_result_after_a_turn_sent_past_a_stop() {
    let (manager, deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    manager.stop_chat("c").await.unwrap();
    finish_turn(&session, false);
    manager.send_message("c", "next", None, None).await.unwrap();
    finish_turn(&session, false);

    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    eventually("result sent", || sent(&session).len() == 3).await;
    assert_eq!(sent(&session), ["first", "next", "result"]);
    eventually("task delivered", || delivery(&deps) == "delivered").await;
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
    assert!(!manager.shared.queue_pauses.contains_key("c"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_completed_turn_keeps_a_pause_that_holds_the_users_prompts() {
    let (manager, deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .enqueue_maintenance_input("c", "held", None, None)
        .await
        .unwrap();
    manager.shared.pause_maintenance_queue("c", "Stopped");
    manager.send_message("c", "next", None, None).await.unwrap();
    finish_turn(&session, false);
    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    let overrides = &manager.shared.pause_overrides;
    eventually("pause kept", || !overrides.resumed.contains("c")).await;

    assert_eq!(sent(&session), ["next"]);
    assert_eq!(delivery(&deps), "queued");
    assert_eq!(
        manager.get_queued_for_chat("c")[0].pause_reason.as_deref(),
        Some("Stopped")
    );
}
