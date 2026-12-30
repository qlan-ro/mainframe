use super::super::idle_compaction_tests::fixture;
use super::super::maintenance_queue_quiescence::tests::{claude, sent};
use super::*;
use mainframe_types::adapter::SessionResult;
use mainframe_types::stopped::continuation_words;

const HOUR: i64 = 3_600_000;
const LIMIT: &str = "You've hit your limit";

fn limit(resets_at: i64) -> SessionResult {
    SessionResult {
        cut_off: Some(CutOff::Limit {
            resets_at: Some(resets_at),
        }),
        total_cost_usd: None,
        usage: None,
        context_tokens: None,
        subtype: Some("success".into()),
        result: Some(LIMIT.into()),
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
    let answer = LeafContent::Text {
        text: LIMIT.into(),
        parent_tool_use_id: None,
    };
    sink.on_message(vec![MessageContent::Leaf(answer)], None);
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

    let answers = manager.get_messages("c").await;
    let answers = mainframe_types::chat_text::last_assistant_text(&answers);
    assert!(!answers.contains(LIMIT), "only the error row says it");

    manager.continue_due(resets_at - 1).await;
    assert_eq!(sent(&session), ["Reconcile the export"]);

    manager.continue_due(resets_at + HOUR).await;
    let after = sent(&session);
    assert_eq!(after.len(), 2);
    assert!(continuation_words(&after[1]).is_some(), "{after:?}");
    assert!(after[1].contains("after=\"limit\"") && after[1].contains("by=\"itself\""));
    assert_eq!(stop(&manager), None);

    let mut done = limit(0);
    (done.cut_off, done.is_error) = (None, Some(false));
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

#[tokio::test(flavor = "multi_thread")]
async fn a_chat_that_did_not_start_says_what_kept_it_from_starting() {
    let (manager, _, _) = fixture(claude()).await;
    manager.save_stop("c", Some(StoppedBy::Restart { at: 1 }), None);
    manager.get_active("c").unwrap().lock_recover().session = None;
    let error = manager.continue_stopped("c", false).await.unwrap_err();
    let reason = manager.get_chat("c").unwrap().failure_reason.unwrap();
    let cause = reason.strip_prefix("Couldn’t continue. ").unwrap();
    assert!(!cause.contains("didn’t start"), "{reason}");
    assert_eq!(error.to_string(), cause, "whoever asked hears the same");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_limit_that_reset_while_no_daemon_ran_still_reads_as_the_limit() {
    let (manager, session) = stopped_at_limit(now_ms() + HOUR).await;
    let past = StoppedBy::Limit {
        resets_at: Some(now_ms() - HOUR),
        waits_for_you: false,
    };
    manager.save_stop("c", Some(past), None);
    manager.recover_stale_working_state();
    manager.continue_due(now_ms() + HOUR).await;
    assert_eq!(sent(&session).len(), 1, "it waits to be asked");
    manager.continue_stopped("c", false).await.unwrap();
    assert!(sent(&session)[1].contains("after=\"limit\""));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_signed_out_chat_says_so_and_goes_on_when_asked() {
    let (manager, _, session) = fixture(claude()).await;
    let ask = manager.send_message("c", "Reconcile the export", None, None);
    ask.await.unwrap();
    let mut ended = limit(0);
    ended.cut_off = Some(CutOff::SignedOut);
    ended.result = Some("Not logged in · Please run /login".into());
    manager.event_handler.build_sink("c", None).on_result(ended);

    let chat = manager.get_chat("c").unwrap();
    assert_eq!(chat.stopped_by, Some(StoppedBy::SignedOut));
    assert!(chat.failure_reason.unwrap().ends_with(" is signed out."));
    manager.continue_stopped("c", false).await.unwrap();
    assert!(sent(&session)[1].contains("after=\"sign-in\""));
    assert_eq!(stop(&manager), None);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_replaced_key_is_tried_once_and_only_by_an_idle_chat() {
    let (manager, _, session) = fixture(claude()).await;
    manager
        .retry_replaced_key("c", "The \"old\" key")
        .await
        .unwrap();
    let [text] = &sent(&session)[..] else {
        panic!("one message")
    };
    assert!(text.contains("after=\"key\"") && text.contains("key=\"The &quot;old&quot; key\""));
    assert!(
        continuation_words(text)
            .unwrap()
            .contains("“The \"old\" key”")
    );

    manager.retry_replaced_key("c", "Postbox").await.unwrap();
    assert_eq!(sent(&session).len(), 1, "it works on the first");
}
