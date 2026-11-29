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

#[tokio::test]
async fn unconfirmed_task_result_leaves_prompt_dispatchable() {
    use mainframe_db::idle_compaction_queue::DeliveryState;

    let (manager, deps, session) = fixture(claude()).await;
    manager
        .send_message("c", "first", None, None)
        .await
        .unwrap();
    manager
        .enqueue_task_result("c", "result", "Review", &["task".into()])
        .await
        .unwrap();
    manager.send_message("c", "next", None, None).await.unwrap();
    let mut result = deps.idle_queue_list("c").unwrap().remove(0);
    result.set_delivery(DeliveryState::Unconfirmed);
    deps.idle_queue_put("c", &result).unwrap();
    finish_turn(&session, false);
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), ["first", "next"]);
}
