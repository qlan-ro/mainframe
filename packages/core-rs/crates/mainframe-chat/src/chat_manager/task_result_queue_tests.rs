use super::idle_compaction_tests::fixture;
use super::maintenance_queue::wait_tests::finish_turn;
use super::maintenance_queue_quiescence::tests::{claude, codex, sent, set};
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;

#[tokio::test(flavor = "multi_thread")]
async fn task_result_releases_at_parent_turn_end() {
    for test_session in [claude(), codex()] {
        let (manager, deps, session) = fixture(test_session).await;
        manager
            .send_message("c", "first", None, None)
            .await
            .unwrap();
        set(&session, InputQuiescence::Busy);
        manager.send_message("c", "user", None, None).await.unwrap();
        manager
            .enqueue_task_result("c", "result", "Review", &["task".into()])
            .await
            .unwrap();
        assert_eq!(manager.get_queued_for_chat("c").len(), 1);
        let chat = manager.get_chat("c").unwrap();
        let outbox = chat.orchestration.agent_outbox.unwrap();
        assert!(outbox[0].system_originated);
        assert_eq!(outbox[0].preview, "Review");
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), ["first"]);
        finish_turn(&session, false);
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), ["first", "result"]);
        assert_eq!(deps.idle_queue_list("c").unwrap()[0].content, "user");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn task_result_releases_promptly_for_an_idle_parent() {
    for test_session in [claude(), codex()] {
        let (manager, _, session) = fixture(test_session).await;
        manager
            .enqueue_task_result("c", "result", "Review", &["task".into()])
            .await
            .unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), ["result"]);
        assert!(manager.get_queued_for_chat("c").is_empty());
        assert!(
            manager
                .get_chat("c")
                .unwrap()
                .orchestration
                .agent_outbox
                .is_none()
        );
    }
}

#[tokio::test]
async fn cold_restore_leaves_task_result_dispatchable() {
    let (manager, deps, session) = fixture(claude()).await;
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    manager
        .enqueue_task_result("c", "result", "Review", &["task".into()])
        .await
        .unwrap();
    manager.shared.merge_idle_history("c", Vec::new()).unwrap();
    assert!(!manager.shared.queue_pauses.contains_key("c"));
    assert_eq!(deps.idle_queue_pause_reason("c").unwrap(), None);
    manager.shared.pause_maintenance_queue("c", "Session ended");
    finish_turn(&session, false);
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["first", "result"]);
}

#[tokio::test(start_paused = true)]
async fn unconfirmed_task_result_holds_prompt_until_stalled() {
    use mainframe_types::orchestration::OutboxDelivery;
    use std::time::Duration;

    let mut fake = claude();
    fake.acknowledge_by_echo = true;
    fake.capture_guard = true;
    let (manager, deps, session) = fixture(fake).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .enqueue_task_result("c", "result", "Review", &["task".into()])
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    let delivery = || {
        manager
            .get_chat("c")
            .unwrap()
            .orchestration
            .agent_outbox
            .unwrap()[0]
            .delivery
    };
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));

    manager.send_message("c", "next", None, None).await.unwrap();
    tokio::time::advance(Duration::from_secs(29)).await;
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["result"]);
    assert_eq!(deps.idle_queue_list("c").unwrap()[1].content, "next");
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));

    tokio::time::advance(Duration::from_secs(1)).await;
    tokio::task::yield_now().await;
    assert_eq!(delivery(), Some(OutboxDelivery::Stalled));
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["result", "next"]);
}

#[tokio::test(start_paused = true)]
async fn task_result_stall_retries_after_queue_read_error() {
    use mainframe_types::orchestration::OutboxDelivery;
    use std::time::Duration;

    let mut fake = claude();
    fake.acknowledge_by_echo = true;
    fake.capture_guard = true;
    let (manager, deps, session) = fixture(fake).await;
    assert!(manager.shared.manager.set(Arc::downgrade(&manager)).is_ok());
    manager
        .enqueue_task_result("c", "result", "Review", &["task".into()])
        .await
        .unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    let delivery = || {
        manager
            .get_chat("c")
            .unwrap()
            .orchestration
            .agent_outbox
            .unwrap()[0]
            .delivery
    };
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));

    manager.send_message("c", "next", None, None).await.unwrap();
    tokio::time::advance(Duration::from_secs(29)).await;
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["result"]);
    assert_eq!(deps.idle_queue_list("c").unwrap()[1].content, "next");
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));

    crate::test_support::FAIL_QUEUE_READ.set(true);
    tokio::time::advance(Duration::from_secs(1)).await;
    tokio::task::yield_now().await;
    crate::test_support::FAIL_QUEUE_READ.set(false);
    assert_eq!(delivery(), Some(OutboxDelivery::Delivering));
    tokio::time::advance(Duration::from_secs(30)).await;
    tokio::task::yield_now().await;
    assert_eq!(delivery(), Some(OutboxDelivery::Stalled));
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["result", "next"]);
}
