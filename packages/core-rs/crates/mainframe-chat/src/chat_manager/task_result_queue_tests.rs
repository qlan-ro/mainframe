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
            .enqueue_task_result("c", "result", "Review")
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
            .enqueue_task_result("c", "result", "Review")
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
