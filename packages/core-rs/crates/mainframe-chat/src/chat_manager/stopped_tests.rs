use super::super::idle_compaction_tests::fixture;
use super::super::maintenance_queue_quiescence::tests::{claude, sent};
use super::*;
use mainframe_types::adapter::SessionResult;
use mainframe_types::stopped::{LimitReached, continuation_words};

const HOUR: i64 = 3_600_000;

fn limit(resets_at: i64) -> SessionResult {
    SessionResult {
        limit: Some(LimitReached {
            resets_at: Some(resets_at),
        }),
        total_cost_usd: None,
        usage: None,
        context_tokens: None,
        subtype: Some("success".into()),
        result: Some("You've hit your limit".into()),
        is_error: Some(true),
    }
}

fn stop(manager: &ChatManager) -> Option<StoppedBy> {
    manager.get_chat("c").unwrap().stopped_by
}

async fn stopped_at_limit(
    resets_at: i64,
) -> (
    Arc<ChatManager>,
    Arc<super::super::idle_test_session::IdleTestSession>,
) {
    let (manager, _, session) = fixture(claude()).await;
    manager
        .send_message("c", "Reconcile the export", None, None)
        .await
        .unwrap();
    manager
        .send_message("c", "Then update the test", None, None)
        .await
        .unwrap();
    let sink = manager.event_handler.build_sink("c", None);
    sink.on_result(limit(resets_at));
    (manager, session)
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_goes_on_at_the_reset_and_then_sends_what_was_queued() {
    let resets_at = now_ms() + HOUR;
    let (manager, session) = stopped_at_limit(resets_at).await;
    let chat = manager.get_chat("c").unwrap();
    assert!(
        chat.failure_reason
            .unwrap()
            .contains("limit is reached. It resets at")
    );

    manager.continue_due(resets_at - 1).await;
    assert_eq!(sent(&session), ["Reconcile the export"]);

    manager.continue_due(resets_at + HOUR).await;
    let after = sent(&session);
    assert_eq!(after.len(), 2);
    assert!(continuation_words(&after[1]).is_some(), "{after:?}");
    assert!(after[1].contains("after=\"limit\"") && after[1].contains("by=\"itself\""));
    assert_eq!(stop(&manager), None);

    let mut done = limit(0);
    (done.limit, done.is_error) = (None, Some(false));
    manager.event_handler.build_sink("c", None).on_result(done);
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session)[2], "Then update the test");
}

#[tokio::test(flavor = "multi_thread")]
async fn wait_for_me_keeps_a_chat_stopped_past_the_reset() {
    let resets_at = now_ms() + HOUR;
    let (manager, session) = stopped_at_limit(resets_at).await;
    let stored = || manager.shared.deps.chats_get("c").unwrap().unwrap();
    assert!(stored().stopped_by.unwrap().continues_at().is_some());
    manager.wait_for_person("c", true);
    manager.continue_due(resets_at + HOUR).await;
    assert_eq!(sent(&session).len(), 1);

    manager.continue_stopped("c", false).await.unwrap();
    assert!(sent(&session)[1].contains("by=\"person\""));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_restart_only_sends_a_chat_on_when_asked() {
    let (manager, _, session) = fixture(claude()).await;
    manager.save_stop("c", Some(StoppedBy::Restart { at: 1 }), None);
    manager.continue_due(i64::MAX - HOUR).await;
    assert!(sent(&session).is_empty());
    manager.continue_stopped("c", false).await.unwrap();
    assert!(sent(&session)[0].contains("after=\"restart\""));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_that_cannot_go_on_says_why_and_can_be_asked_again() {
    let (manager, _, session) = fixture(claude()).await;
    manager.save_stop("c", Some(StoppedBy::Restart { at: 1 }), None);
    manager.show_error("c", "An earlier failure".into()).await;
    *session.send_failure.lock().unwrap() = Some(
        mainframe_adapter_api::AdapterError::DeliveryRejected("Claude is signed out".into()),
    );
    manager.continue_stopped("c", false).await.unwrap_err();

    let last = manager.get_messages("c").await.last().cloned().unwrap();
    let shown = format!("{:?}", last.content);
    assert!(
        shown.contains("Couldn’t continue") && shown.contains("signed out"),
        "{shown}"
    );
    let chat = manager.get_chat("c").unwrap();
    assert!(chat.failure_reason.unwrap().contains("signed out"));
    assert_eq!(chat.stopped_by, Some(StoppedBy::Restart { at: 1 }));
}
