//! A queued task result leaving the queue unsent: read through a tool, or
//! cancelled with its chat.
use super::idle_compaction_tests::fixture;
use super::maintenance_queue_pause::task_result_tests::delivery;
use super::maintenance_queue_payload::tests::{reviewer, task};
use super::maintenance_queue_quiescence::tests::claude;
use super::tests::{owe_second_task, result_uuid, seed_provider_history};
use super::*;
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_types::orchestration::QueuedTaskResult;
use mainframe_types::sync::LockExt as _;

pub(super) fn block(task: &str) -> String {
    let chat = task.replace("task", "child");
    format!(
        "<mainframe-task-result task=\"{task}\" chat=\"{chat}\" status=\"completed\">\nok\n</mainframe-task-result>"
    )
}

pub(super) fn delivery_of(deps: &crate::test_support::FakeDeps, task: &str) -> String {
    let (db, task) = (deps.store.idle_db.get().unwrap(), task.to_owned());
    db.call_blocking(move |d| {
        let sql = "SELECT delivery FROM delegated_tasks WHERE id=?1";
        Ok(d.connection().query_row(sql, [task], |row| row.get(0))?)
    })
    .unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn withdrawing_a_read_result_keeps_its_unread_siblings() {
    let (manager, deps, _session) = fixture(claude()).await;
    *deps.store.bot.lock_recover() = Some(Ok(reviewer()));
    manager.shared.pause_maintenance_queue("c", "Stopped");
    let results: Vec<QueuedTaskResult> = task().into_iter().chain(owe_second_task(&deps)).collect();
    let body = [block("task"), block("task2")].join("\n\n");
    manager
        .enqueue_task_result("c", &body, "Review", &results)
        .await
        .unwrap();

    let withdraw = |task: &'static str, wanted: bool| {
        let manager = manager.clone();
        async move {
            let wanted = move || wanted;
            let taken = manager.withdraw_queued_task_result("c", task, &wanted);
            taken.await.unwrap().is_some()
        }
    };
    assert!(!withdraw("other", true).await, "not queued");
    assert!(!withdraw("task", false).await, "reader left");
    assert_eq!(delivery_of(&deps, "task"), "queued");
    assert!(withdraw("task", true).await);
    let row = deps.idle_queue_list("c").unwrap().remove(0);
    assert_eq!(row.content, block("task2"));
    assert_eq!(row.prepared_text, block("task2"));
    assert_eq!(row.task_results, results[1..]);
    assert_eq!(shown(&manager, &row.message.id), Some(block("task2")));
    assert_eq!(delivery_of(&deps, "task"), "acknowledged");
    assert_eq!(delivery_of(&deps, "task2"), "queued");

    assert!(withdraw("task2", true).await);
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
    assert_eq!(shown(&manager, &row.message.id), None);
    assert_eq!(delivery_of(&deps, "task2"), "acknowledged");
}

/// The text the chat shows for its queued message `id`.
pub(super) fn shown(manager: &ChatManager, id: &str) -> Option<String> {
    let messages = manager.shared.messages.lock_recover();
    let message = messages.get("c")?.iter().find(|m| m.id == id)?.clone();
    message.content.into_iter().find_map(|block| match block {
        MessageContent::Leaf(LeafContent::Text { text, .. }) => Some(text),
        _ => None,
    })
}

fn unconfirmed() -> super::idle_test_session::IdleTestSession {
    let mut fake = claude();
    fake.acknowledge_by_echo = true;
    fake.capture_guard = true;
    fake
}

#[tokio::test(start_paused = true)]
async fn a_result_written_without_a_receipt_is_not_withdrawn() {
    let (manager, deps, _session) = fixture(unconfirmed()).await;
    manager
        .enqueue_task_result("c", &block("task"), "Review", &task())
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    let row = &deps.idle_queue_list("c").unwrap()[0];
    assert_eq!(row.delivery, DeliveryState::Unconfirmed);

    let withdrawn = manager.withdraw_queued_task_result("c", "task", &|| true);
    assert_eq!(withdrawn.await.unwrap(), None);
    assert_eq!(deps.idle_queue_list("c").unwrap().len(), 1);
    assert_eq!(delivery(&deps), "queued");
}

/// End settles a queued result by what its provider is known to hold.
#[tokio::test(start_paused = true)]
async fn ending_the_parent_drops_only_results_known_unsent() {
    for (case, written, provider_has_it, settled) in [
        ("never written", false, false, "dropped"),
        ("written, not in the transcript", true, false, "dropped"),
        ("written, in the transcript", true, true, "delivered"),
    ] {
        let (manager, deps, _session) = fixture(unconfirmed()).await;
        if !written {
            manager.shared.pause_maintenance_queue("c", "Stopped");
        }
        manager
            .enqueue_task_result("c", &block("task"), "Review", &task())
            .await
            .unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        let uuid = result_uuid(&deps);
        seed_provider_history(&manager, &deps, provider_has_it.then_some(uuid.as_str()));

        manager.end_chat("c").await;
        assert!(deps.idle_queue_list("c").unwrap().is_empty(), "{case}");
        assert_eq!(delivery(&deps), settled, "{case}");
    }
}

/// End waits out a write the drain has in flight, and settles what it wrote
/// by the provider's transcript rather than by a read taken before it.
#[tokio::test(start_paused = true)]
async fn ending_the_parent_waits_out_a_write_in_flight() {
    let (manager, deps, _session) = fixture(unconfirmed()).await;
    manager.shared.pause_maintenance_queue("c", "Stopped");
    manager
        .enqueue_task_result("c", &block("task"), "Review", &task())
        .await
        .unwrap();
    let mut row = deps.idle_queue_list("c").unwrap().remove(0);
    let drain = manager.handoff_locks.acquire("maintenance:c").await;
    let mut ending = tokio::spawn({
        let manager = manager.clone();
        async move { manager.end_chat("c").await }
    });
    let waited = tokio::time::timeout(std::time::Duration::from_secs(1), &mut ending);
    assert!(waited.await.is_err(), "End read the queue past the drain");

    row.attempt = Some("written".into());
    row.set_delivery(DeliveryState::Unconfirmed);
    deps.idle_queue_replace("c", &row.uuid, &row).unwrap();
    seed_provider_history(&manager, &deps, Some(&row.uuid));
    drop(drain);
    ending.await.unwrap();
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
    assert_eq!(delivery(&deps), "delivered");
}
