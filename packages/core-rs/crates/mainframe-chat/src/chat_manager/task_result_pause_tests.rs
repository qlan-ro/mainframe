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

#[derive(Clone, Copy, Debug)]
enum Then {
    Nothing,
    /// The daemon restarts after the turn: only the store remembers the pause.
    Restart,
    /// The user stops the turn sent past the pause too.
    StopAgain,
}

/// A Stop, then a turn the user sends past its pause, then a task result.
#[tokio::test(flavor = "multi_thread")]
async fn a_turn_sent_past_a_stop_lets_task_results_through_until_the_next_stop() {
    let cases = [
        ("idle parent", false, Then::Nothing, true),
        ("after a restart", false, Then::Restart, true),
        ("with the user's prompt held", true, Then::Nothing, true),
        (
            "after a restart with the user's prompt held",
            true,
            Then::Restart,
            true,
        ),
        ("stopped again", false, Then::StopAgain, false),
    ];
    for (case, held_prompt, then, result_sent) in cases {
        let (manager, deps, session) = fixture(claude()).await;
        let schedule_drains = || {
            let drains = manager.shared.manager.set(Arc::downgrade(&manager));
            assert!(drains.is_ok());
        };
        // A drain scheduled before a restart dies with it, so it must not see the cleared pause.
        if !matches!(then, Then::Restart) {
            schedule_drains();
        }
        manager
            .send_message("c", "first", None, None)
            .await
            .unwrap();
        if held_prompt {
            let held = manager.enqueue_maintenance_input("c", "held", None, None);
            held.await.unwrap();
        }
        manager.stop_chat("c").await.unwrap();
        finish_turn(&session, false);
        manager.send_message("c", "next", None, None).await.unwrap();
        if matches!(then, Then::StopAgain) {
            manager.stop_chat("c").await.unwrap();
        }
        finish_turn(&session, false);
        if matches!(then, Then::Restart) {
            manager.shared.queue_pauses.clear();
            manager.shared.pause_overrides.admits_results.clear();
            schedule_drains();
        }

        manager
            .enqueue_task_result("c", "result", "Review", &task())
            .await
            .unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        let (sends, settled) = if result_sent {
            eventually(case, || sent(&session).len() == 3).await;
            eventually(case, || delivery(&deps) == "delivered").await;
            (vec!["first", "next", "result"], "delivered")
        } else {
            (vec!["first", "next"], "queued")
        };
        assert_eq!(sent(&session), sends, "{case}");
        assert_eq!(delivery(&deps), settled, "{case}");
        let queue: Vec<_> = deps.idle_queue_list("c").unwrap();
        let held: Vec<_> = queue.iter().map(|input| input.content.as_str()).collect();
        let expected_queue = match (held_prompt, result_sent) {
            (true, _) => vec!["held"],
            (false, true) => vec![],
            (false, false) => vec!["result"],
        };
        assert_eq!(held, expected_queue, "{case}");
        // A pause that held no prompt ended at "next"; only a held prompt or a fresh Stop keeps one.
        let paused = held_prompt || matches!(then, Then::StopAgain);
        assert_eq!(
            manager.shared.queue_input_paused("c", None),
            paused,
            "{case}"
        );
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn resume_ends_a_pause_with_what_let_results_past_it() {
    let (manager, deps, session) = fixture(claude()).await;
    manager.shared.pause_maintenance_queue("c", "Stopped");
    manager.send_message("c", "next", None, None).await.unwrap();
    finish_turn(&session, false);
    manager.shared.release_past_pause("c", "row");
    let epoch = manager.shared.pause_epoch("c");

    manager.resume_maintenance_queue("c").await.unwrap();
    manager.shared.pause_maintenance_queue("c", "Stopped");

    assert!(manager.shared.queue_input_paused("c", Some("row")));
    assert!(manager.shared.pause_epoch("c") > epoch);
    let pause = deps.idle_queue_pause("c").unwrap().unwrap();
    assert!(!pause.admits_results);
}

/// A parent listed after a restart, before its history restores, still
/// offers Retry for a result its stored Stop holds.
#[tokio::test(flavor = "multi_thread")]
async fn a_cold_parent_lists_a_result_its_stored_stop_holds_as_stalled() {
    let (manager, _deps, _session) = fixture(claude()).await;
    manager.shared.pause_maintenance_queue("c", "Stopped");
    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    manager.shared.queue_pauses.clear();

    let chat = manager.get_chat("c").unwrap();
    let outbox = chat.orchestration.agent_outbox.unwrap();
    assert_eq!(
        outbox[0].delivery,
        Some(mainframe_types::orchestration::OutboxDelivery::Stalled)
    );
    assert!(
        !manager.shared.queue_pauses.contains_key("c"),
        "listing restores nothing"
    );
}
