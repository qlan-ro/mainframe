use super::idle_compaction_tests::fixture;
use super::maintenance_queue_pause::task_result_tests::{delivery, eventually};
use super::maintenance_queue_payload::tests::task;
use super::maintenance_queue_quiescence::tests::{claude, sent};
use super::*;
use mainframe_db::idle_compaction_queue::DeliveryState;
use mainframe_types::chat::ChatStatus;
use mainframe_types::orchestration::{OutboxDelivery, QueuedTaskResult};
use mainframe_types::sync::LockExt as _;

pub(super) fn result_uuid(deps: &crate::test_support::FakeDeps) -> String {
    let queue = deps.idle_queue_list("c").unwrap();
    let row = queue
        .iter()
        .find(|input| input.task_result_uuid().is_some());
    row.unwrap().uuid.clone()
}

/// The orchestration does not hold the result, so the queue's is retried.
fn not_held() -> std::future::Ready<Option<bool>> {
    std::future::ready(None)
}

fn outbox(manager: &ChatManager) -> Vec<mainframe_types::orchestration::AgentOutboxEntry> {
    let chat = manager.get_chat("c").unwrap();
    chat.orchestration.agent_outbox.unwrap_or_default()
}

#[tokio::test(flavor = "multi_thread")]
async fn retry_sends_a_paused_result_and_leaves_the_users_prompts_paused() {
    let (manager, deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .enqueue_maintenance_input("c", "held", None, None)
        .await
        .unwrap();
    manager.shared.pause_maintenance_queue("c", "Stopped");
    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    assert!(sent(&session).is_empty());
    assert_eq!(delivery(&deps), "queued");
    let entry = outbox(&manager).remove(0);
    assert_eq!(
        (entry.from_chat_id.as_str(), entry.delivery),
        ("child", Some(OutboxDelivery::Stalled))
    );

    assert_eq!(
        manager
            .retry_task_result("c", "missing", not_held())
            .await
            .unwrap(),
        None
    );
    let retried = manager.retry_task_result("c", &entry.entry_id, not_held());
    assert_eq!(retried.await.unwrap(), Some(true));
    eventually("result sent", || sent(&session) == ["result"]).await;
    eventually("task delivered", || delivery(&deps) == "delivered").await;
    assert!(outbox(&manager).is_empty());
    assert_eq!(deps.idle_queue_list("c").unwrap()[0].content, "held");
    assert!(manager.shared.queue_input_paused("c", None));
}

#[tokio::test(flavor = "multi_thread")]
async fn retry_resends_a_rejected_result_once() {
    let (manager, deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    *session.send_failure.lock_recover() =
        Some(AdapterError::DeliveryRejected("stdin closed".into()));
    manager
        .enqueue_task_result("c", "result", "Review", &task())
        .await
        .unwrap();
    // The drain enqueueing scheduled may meet the rejection first.
    let _ = manager.drain_scheduled_queue("c").await;
    let row = || deps.idle_queue_list("c").unwrap()[0].delivery;
    eventually("write rejected", || row() == DeliveryState::Rejected).await;
    let uuid = result_uuid(&deps);
    assert_eq!(delivery(&deps), "queued");

    let retried = manager.retry_task_result("c", &uuid, not_held());
    assert_eq!(retried.await.unwrap(), Some(true));
    eventually("result resent", || sent(&session).len() == 2).await;
    eventually("task delivered", || delivery(&deps) == "delivered").await;
    assert_eq!(sent(&session), ["result", "result"]);
}

#[tokio::test(start_paused = true)]
async fn retry_of_an_unconfirmed_result_resends_only_what_the_provider_lacks() {
    for (provider_has_it, expected_sends) in [(true, 1), (false, 2)] {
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
        let uuid = result_uuid(&deps);
        assert_eq!(
            manager
                .retry_task_result("c", &uuid, not_held())
                .await
                .unwrap(),
            Some(false),
            "awaiting its echo, provider_has_it={provider_has_it}"
        );
        tokio::time::advance(std::time::Duration::from_secs(30)).await;
        tokio::task::yield_now().await;
        let entry = outbox(&manager).remove(0);
        assert_eq!(entry.delivery, Some(OutboxDelivery::Stalled));

        seed_provider_history(&manager, &deps, provider_has_it.then_some(uuid.as_str()));
        let retried = manager.retry_task_result("c", &uuid, not_held()).await;
        assert_eq!(
            retried.unwrap(),
            Some(true),
            "provider_has_it={provider_has_it}"
        );
        manager.drain_scheduled_queue("c").await.unwrap();
        let sends = sent(&session).len();
        assert_eq!(sends, expected_sends, "provider_has_it={provider_has_it}");
        let settled = if provider_has_it {
            "delivered"
        } else {
            "queued"
        };
        assert_eq!(
            delivery(&deps),
            settled,
            "provider_has_it={provider_has_it}"
        );
    }
}

pub(super) fn seed_provider_history(
    manager: &ChatManager,
    deps: &crate::test_support::FakeDeps,
    input: Option<&str>,
) {
    let cell = manager.shared.active("c").unwrap();
    cell.lock_recover().chat.vendor_session_id = Some("native".into());
    let message = |id: &str| ChatMessage {
        id: id.into(),
        chat_id: "c".into(),
        r#type: ChatMessageType::User,
        content: Vec::new(),
        timestamp: "t".into(),
        metadata: None,
    };
    let history = input.into_iter().map(message).collect();
    *deps.adapters.history.lock_recover() = Some(history);
}

/// Seeds a second owed task, `task2`, delegated by "c" to "child2".
pub(super) fn owe_second_task(deps: &crate::test_support::FakeDeps) -> [QueuedTaskResult; 1] {
    let db = deps.store.idle_db.get().unwrap();
    db.call_blocking(|d| {
        d.connection().execute_batch(
            "INSERT INTO delegated_tasks(id,parent_chat_id,child_chat_id,status,depth,delivery,created_at,updated_at)
             VALUES ('task2','c','child2','completed',1,'owed','','')",
        )?;
        Ok(())
    })
    .unwrap();
    [QueuedTaskResult {
        task_id: "task2".into(),
        child_chat_id: "child2".into(),
    }]
}

async fn paused_results(
    manager: &ChatManager,
    deps: &crate::test_support::FakeDeps,
) -> (String, String) {
    manager.shared.pause_maintenance_queue("c", "Stopped");
    let second = owe_second_task(deps);
    for (content, tasks) in [("first", &task()), ("second", &second)] {
        let queued = manager.enqueue_task_result("c", content, "Review", tasks);
        queued.await.unwrap();
    }
    let queue = deps.idle_queue_list("c").unwrap();
    (queue[0].uuid.clone(), queue[1].uuid.clone())
}

#[tokio::test(flavor = "multi_thread")]
async fn retry_sends_the_selected_result_past_an_earlier_held_one() {
    let (manager, deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    let (_, second) = paused_results(&manager, &deps).await;

    let retried = manager.retry_task_result("c", &second, not_held());
    assert_eq!(retried.await.unwrap(), Some(true));
    let queue = || deps.idle_queue_list("c").unwrap();
    eventually("selected result taken", || queue().len() == 1).await;
    assert_eq!(sent(&session), ["second"]);
    assert_eq!(queue()[0].content, "first");
    assert_eq!(delivery(&deps), "queued");
}

/// A Stop that lands while the retry waits on the orchestration (its flush
/// lock) keeps the queued result held.
#[tokio::test(flavor = "multi_thread")]
async fn a_stop_since_the_retry_began_keeps_the_result_held() {
    let (manager, deps, session) = fixture(claude()).await;
    let (first, _) = paused_results(&manager, &deps).await;
    let stop_meanwhile = async {
        manager.stop_chat("c").await.unwrap();
        None
    };

    let retried = manager.retry_task_result("c", &first, stop_meanwhile);
    assert_eq!(retried.await.unwrap(), Some(false));
    manager.drain_scheduled_queue("c").await.unwrap();
    assert!(sent(&session).is_empty());
    assert!(manager.shared.queue_input_paused("c", Some(&first)));
}

#[tokio::test(flavor = "multi_thread")]
async fn retry_restarts_an_offloaded_parent_and_stays_retryable_when_it_cannot() {
    let (manager, deps, session) = fixture(claude()).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    let (first, _) = paused_results(&manager, &deps).await;
    let cell = manager.shared.active("c").unwrap();
    cell.lock_recover().chat.status = ChatStatus::Archived;
    let archived = manager.retry_task_result("c", &first, not_held()).await;
    assert_eq!(archived.unwrap(), Some(false), "archived");
    cell.lock_recover().chat.status = ChatStatus::Active;
    manager.shared.active_chats.remove("c");

    deps.set_spawn_ok(false);
    assert!(
        manager
            .retry_task_result("c", &first, not_held())
            .await
            .is_err()
    );
    let entry = outbox(&manager).remove(0);
    assert_eq!(entry.delivery, Some(OutboxDelivery::Stalled));
    assert_eq!(delivery(&deps), "queued");

    deps.set_spawn_ok(true);
    deps.set_session_to_return(session.clone());
    let retried = manager.retry_task_result("c", &first, not_held());
    assert_eq!(retried.await.unwrap(), Some(true));
    eventually("result sent", || sent(&session) == ["first"]).await;
    eventually("task delivered", || delivery(&deps) == "delivered").await;
}
