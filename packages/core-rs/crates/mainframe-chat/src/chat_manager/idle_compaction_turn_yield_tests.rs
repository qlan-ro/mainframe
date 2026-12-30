//! A turn the CLI starts on its own (after a background task, say) and idle
//! compaction's reservation of the same chat.
use super::super::idle_compaction_tests::{compactor, fixture};
use super::super::idle_test_session::IdleTestSession;
use super::super::*;
use super::{block_idle_db, start_turn, success};
use mainframe_adapter_api::SessionSink;
use mainframe_types::sync::LockExt as _;
use mainframe_types::transcript_presentation::TranscriptPresentation;

fn text(body: &str) -> Vec<MessageContent> {
    vec![MessageContent::Leaf(LeafContent::Text {
        text: body.into(),
        parent_tool_use_id: None,
    })]
}

fn state(manager: &ChatManager) -> Option<Option<ProcessState>> {
    manager
        .shared
        .active("c")
        .unwrap()
        .lock_recover()
        .chat
        .process_state
}

fn has_text(manager: &ChatManager, body: &str) -> bool {
    let messages = manager.shared.messages.lock_recover();
    messages.get("c").is_some_and(|ms| {
        ms.iter().any(|m| {
            m.content.iter().any(
                |c| matches!(c, MessageContent::Leaf(LeafContent::Text { text, .. }) if text == body),
            )
        })
    })
}

#[derive(Clone, Copy, Debug)]
enum FirstEvent {
    Message,
    Partial,
    PresentedPartial,
}

fn start_cli_turn(sink: &Arc<dyn SessionSink>, first: FirstEvent) {
    match first {
        FirstEvent::Message => sink.on_message(text("first block"), None),
        FirstEvent::Partial => sink.on_message_partial("api-1", text("first")),
        FirstEvent::PresentedPartial => {
            let presentation: TranscriptPresentation = serde_json::from_value(serde_json::json!({
                "version": 1, "provider": "claude", "turnId": "t1",
                "state": "running", "finalEligible": false
            }))
            .unwrap();
            sink.on_message_partial_with_presentation("api-1", text("first"), None, presentation);
        }
    }
}

const FIRST_EVENTS: [FirstEvent; 3] = [
    FirstEvent::Message,
    FirstEvent::Partial,
    FirstEvent::PresentedPartial,
];

#[tokio::test(flavor = "multi_thread")]
async fn a_running_turn_refuses_the_reservation_until_its_result() {
    let (manager, _, session) = fixture(IdleTestSession::new()).await;
    start_turn(&manager);
    assert!(manager.lifecycle.try_claim_maintenance("c").is_none());
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    sink.on_result(success());
    assert!(manager.lifecycle.try_claim_maintenance("c").is_some());
}

#[tokio::test(flavor = "multi_thread")]
async fn a_cli_turn_refuses_the_reservation_from_its_first_streamed_token() {
    for first in FIRST_EVENTS {
        let (manager, _, session) = fixture(IdleTestSession::new()).await;
        let sink = session.sink.lock_recover().as_ref().unwrap().clone();
        start_cli_turn(&sink, first);
        assert_eq!(
            state(&manager),
            Some(Some(ProcessState::Working)),
            "{first:?}"
        );
        assert!(
            manager.lifecycle.try_claim_maintenance("c").is_none(),
            "{first:?}"
        );
        sink.on_message(text("reply"), None);
        sink.on_result(success());
        assert_eq!(state(&manager), Some(Some(ProcessState::Idle)), "{first:?}");
        assert!(
            manager.lifecycle.try_claim_maintenance("c").is_some(),
            "{first:?}"
        );
    }
}

/// The reservation came first; the turn takes the chat back and keeps all its events.
#[tokio::test(flavor = "multi_thread")]
async fn a_cli_turn_under_a_held_reservation_keeps_its_events() {
    for first in FIRST_EVENTS {
        let (manager, _, session) = fixture(IdleTestSession::new()).await;
        let sink = session.sink.lock_recover().as_ref().unwrap().clone();
        let claim = manager.lifecycle.try_claim_maintenance("c").unwrap();
        start_cli_turn(&sink, first);
        assert!(!manager.shared.maintenance.active("c"), "{first:?}");
        assert_eq!(
            state(&manager),
            Some(Some(ProcessState::Working)),
            "{first:?}"
        );
        sink.on_message(text("reply"), None);
        sink.on_result(success());
        assert!(has_text(&manager, "reply"), "{first:?}");
        assert_eq!(state(&manager), Some(Some(ProcessState::Idle)), "{first:?}");
        drop(claim);
        assert!(
            manager.lifecycle.try_claim_maintenance("c").is_some(),
            "{first:?}"
        );
    }
}

/// Reserved, not yet dispatched: the turn starts and the compaction is never sent into it.
#[tokio::test(flavor = "multi_thread")]
async fn a_cli_turn_between_reservation_and_dispatch_is_not_compacted() {
    let (manager, deps, session) = fixture(IdleTestSession::new()).await;
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    let release = block_idle_db(&deps);
    let c = compactor(&manager);
    let worker = tokio::spawn(async move { c.evaluate("c").await });
    super::super::maintenance_queue_pause::task_result_tests::eventually("reserved", || {
        manager.shared.maintenance.active("c")
    })
    .await;
    // Off the runtime: the message's display reads queue on the parked actor.
    let turn_sink = sink.clone();
    let message = tokio::task::spawn_blocking(move || {
        turn_sink.on_message(text("background task finished"), None)
    });
    super::super::maintenance_queue_pause::task_result_tests::eventually("yielded", || {
        !manager.shared.maintenance.active("c")
    })
    .await;
    release.send(()).unwrap();
    message.await.unwrap();
    worker.await.unwrap();
    assert!(session.requests.lock_recover().is_empty());
    assert!(has_text(&manager, "background task finished"));
    sink.on_result(success());
    assert_eq!(state(&manager), Some(Some(ProcessState::Idle)));
}

/// The CLI ran a turn after the compaction finished, before the daemon let go
/// of the chat: that turn's message and result are kept.
#[tokio::test(flavor = "multi_thread")]
async fn a_cli_turn_while_the_compaction_is_in_flight_keeps_its_events() {
    let (manager, _deps, session) = fixture(IdleTestSession::new()).await;
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    let c = compactor(&manager);
    let worker = tokio::spawn(async move { c.evaluate("c").await });
    session.started.notified().await;
    sink.on_message(text("after compaction"), None);
    sink.on_result(success());
    assert!(has_text(&manager, "after compaction"));
    assert_eq!(state(&manager), Some(Some(ProcessState::Idle)));
    session.finish.notify_one();
    worker.await.unwrap();
    assert_eq!(session.requests.lock_recover().len(), 1);
    assert_eq!(state(&manager), Some(Some(ProcessState::Idle)));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_send_while_the_reservation_is_held_runs_after_it_and_finishes() {
    let (manager, _, session) = fixture(IdleTestSession::new()).await;
    let claim = manager.lifecycle.try_claim_maintenance("c").unwrap();
    manager.send_message("c", "next", None, None).await.unwrap();
    assert!(session.sent.lock_recover().is_empty());
    drop(claim);
    manager.drain_maintenance_queue("c").await.unwrap();
    assert_eq!(session.sent.lock_recover().len(), 1);
    assert!(manager.lifecycle.try_claim_maintenance("c").is_none());
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    sink.on_message(text("reply"), None);
    sink.on_result(success());
    assert_eq!(state(&manager), Some(Some(ProcessState::Idle)));
}

/// A CLI turn that fails before streaming anything still reaches a reserved chat.
#[tokio::test(flavor = "multi_thread")]
async fn an_error_only_cli_turn_under_a_held_reservation_reaches_the_chat() {
    let (manager, _, session) = fixture(IdleTestSession::new()).await;
    let sink = session.sink.lock_recover().as_ref().unwrap().clone();
    let claim = manager.lifecycle.try_claim_maintenance("c").unwrap();
    let mut failed = success();
    failed.subtype = Some("error_during_execution".into());
    failed.is_error = Some(true);
    failed.result = Some("provider failed".into());
    sink.on_result(failed);
    assert!(!manager.shared.maintenance.active("c"));
    let errors = manager.shared.messages.lock_recover().get("c").map_or(0, |ms| {
        ms.iter()
            .filter(|m| m.content.iter().any(|c| matches!(c, MessageContent::Node(mainframe_types::chat::MessageContentNode::Error { message, .. }) if message == "provider failed")))
            .count()
    });
    assert_eq!(errors, 1, "the turn's error result was dropped");
    assert_eq!(state(&manager), Some(Some(ProcessState::Idle)));
    drop(claim);
}
