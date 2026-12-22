//! What a `session/cancel` reports when it stops nothing: no turn it did not
//! end is reported cancelled, a Stop that fails is reported as a warning with
//! the turn's state restated, and nothing queued behind either stalls.

use std::sync::atomic::Ordering;

use mainframe_adapter_api::AdapterError;
use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};
use tokio::sync::broadcast::Receiver;

use super::cancel_tests::{cancel, withdrawn};
use super::interaction_tests::forms_client;
use super::tests::{Client, Session, answered_with, prompt};

/// Whether `frame` is an idle `state_update`.
pub(super) fn idle(frame: &Value) -> bool {
    let update = &frame["params"]["update"];
    update["sessionUpdate"] == "state_update" && update["state"] == "idle"
}

/// Whether `frame` is the idle `state_update` that ends a turn with `reason`.
pub(super) fn ended(reason: &str) -> impl Fn(&Value) -> bool + '_ {
    move |frame: &Value| idle(frame) && frame["params"]["update"]["stopReason"] == reason
}

/// Whether `frame` is a `state_update` reporting `state`.
pub(super) fn in_state(state: &str) -> impl Fn(&Value) -> bool + '_ {
    move |frame: &Value| {
        let update = &frame["params"]["update"];
        update["sessionUpdate"] == "state_update" && update["state"] == state
    }
}

pub(super) fn notice(frame: &Value) -> bool {
    frame["params"]["update"]["sessionUpdate"] == "notice"
}

/// A Stop that failed, as `client` sees it: one warning, then the turn's
/// state restated as `state` so a client showing the turn stopping can stop
/// it again, and no idle.
pub(super) async fn stop_failed(client: &mut Client, state: &str) -> Value {
    let warning = client.take(notice).await;
    assert_eq!(warning["params"]["update"]["severity"], "warning");
    let warned = client.arrivals(notice);
    assert_eq!(warned.len(), 1, "one warning");
    let restated = client.arrivals(in_state(state));
    assert!(
        restated.last() > Some(&warned[0]),
        "the turn's state follows"
    );
    assert!(!client.got(idle), "a failed Stop reported an idle");
    warning
}

/// No legacy error went out for `chat` since `events` subscribed.
pub(super) fn without_errors(events: &mut Receiver<DaemonEvent>, chat: &str) {
    let errors = std::iter::from_fn(|| events.try_recv().ok()).filter(
        |event| matches!(event, DaemonEvent::Error { chat_id: Some(id), .. } if id == chat),
    );
    assert_eq!(errors.count(), 0, "a legacy error went out");
}

/// A cancel with no turn running stops nothing: it reports no turn, and the
/// next turn ends with its own stop reason.
#[tokio::test]
async fn a_cancel_with_nothing_running_reports_no_cancelled_turn() {
    let session = Session::new().await;
    let mut client = session.client();
    session
        .send(&client, prompt(1, &session.chat, "first"))
        .await;
    client.reply(1).await;
    session.finish_turn();
    client.take(ended("end_turn")).await;

    session.send(&client, cancel(&session.chat)).await;
    session
        .send(&client, prompt(2, &session.chat, "second"))
        .await;
    let second = client.reply(2).await;
    assert_eq!(
        second["result"],
        answered_with(&session.inserted("second").await[0])
    );
    assert!(!client.got(idle), "the cancel reported a turn");
    assert!(!client.got(notice), "the cancel raised a notice");
    session.finish_turn();
    let last = client.take(idle).await;
    assert_eq!(last["params"]["update"]["stopReason"], "end_turn");
    assert_eq!(session.agent_got(), ["first", "second"]);
}

/// A Stop the agent refuses leaves its turn running. The turn's own end is
/// reported, input queued in the app before the cancel still goes out, and
/// a prompt sent after the cancel follows it with no queue resume.
#[tokio::test]
async fn a_refused_cancel_reports_the_turn_s_own_end_and_holds_nothing_up() {
    let session = Session::new().await;
    let mut client = session.client();
    let manager = &session.ctx.chat.chat_manager;
    session.busy().await;
    manager
        .send_message(&session.chat, "queued in the app", None, None)
        .await
        .unwrap();
    session.wait_until_queued(1).await;
    session.live.refuse_interrupt.store(true, Ordering::SeqCst);

    session.send(&client, cancel(&session.chat)).await;
    stop_failed(&mut client, "running").await;
    session
        .send(&client, prompt(2, &session.chat, "later"))
        .await;
    session.wait_until_queued(2).await;
    session.finish_turn();
    let end = client.take(idle).await;
    assert_eq!(end["params"]["update"]["stopReason"], "end_turn");
    session.wait_until_sent(2).await;
    session.finish_turn();
    let later = client.reply(2).await;
    assert_eq!(
        later["result"],
        answered_with(&session.inserted("later").await[0])
    );
    assert_eq!(session.agent_got(), ["work", "queued in the app", "later"]);
}

/// The queue as clients see it: each prompt's text and pause reason.
fn listed(session: &Session) -> Vec<(String, Option<String>)> {
    let queue = session
        .ctx
        .chat
        .chat_manager
        .get_queued_for_chat(&session.chat);
    let rows = queue.into_iter();
    rows.map(|row| (row.content, row.pause_reason)).collect()
}

#[tokio::test]
async fn a_refused_cancel_keeps_an_earlier_pause_and_gives_back_no_withdrawn_prompt() {
    let session = Session::new().await;
    let mut client = session.client();
    let manager = &session.ctx.chat.chat_manager;
    session.busy().await;
    manager
        .send_message(&session.chat, "queued in the app", None, None)
        .await
        .unwrap();
    session.wait_until_queued(1).await;
    let error = AdapterError::Message("provider error".into());
    session.live.sink(&session.chat).on_error(error);
    let paused = Some("Error: Provider error".to_owned());
    let earlier = vec![("queued in the app".to_owned(), paused)];
    assert_eq!(listed(&session), earlier);

    let command = prompt(2, &session.chat, "/launch-config");
    session.send(&client, command).await;
    let mut linked = prompt(3, &session.chat, "Compare");
    let link = json!({ "type": "resource_link", "uri": "file:///w/notes.md", "name": "notes.md" });
    linked["params"]["prompt"]
        .as_array_mut()
        .unwrap()
        .push(link);
    session.send(&client, linked).await;
    session.wait_until_queued(3).await;
    session.live.refuse_interrupt.store(true, Ordering::SeqCst);
    let mut events = session.ctx.core.broadcast.subscribe();

    session.send(&client, cancel(&session.chat)).await;
    stop_failed(&mut client, "running").await;
    without_errors(&mut events, &session.chat);
    let cancelled = (json!(-32800), json!("session_cancel"));
    assert_eq!(withdrawn(&client.reply(2).await), cancelled);
    assert_eq!(withdrawn(&client.reply(3).await), cancelled);
    assert_eq!(listed(&session), earlier);

    session.finish_turn();
    client.take(ended("end_turn")).await;
    assert_eq!(session.agent_got(), ["work"]);
    manager
        .resume_maintenance_queue(&session.chat)
        .await
        .unwrap();
    session.wait_until_sent(2).await;
    session.finish_turn();
    client.take(ended("end_turn")).await;
    assert_eq!(session.agent_got(), ["work", "queued in the app"]);
    assert!(listed(&session).is_empty());
}

/// With no turn queue, a cancel takes back the input queued in the app only
/// once the turn stopped: a refused one keeps it, and it goes out once.
#[tokio::test]
async fn a_cancel_without_a_turn_queue_takes_back_queued_input_only_if_the_turn_stopped() {
    for refused in [true, false] {
        let session = Session::without_turn_queue().await;
        let mut client = session.client();
        let manager = &session.ctx.chat.chat_manager;
        session.busy().await;
        session.live.not_ready.store(true, Ordering::SeqCst);
        manager
            .send_message(&session.chat, "queued in the app", None, None)
            .await
            .unwrap();
        session.wait_until_queued(1).await;
        session
            .live
            .refuse_interrupt
            .store(refused, Ordering::SeqCst);
        let mut events = session.ctx.core.broadcast.subscribe();

        session.send(&client, cancel(&session.chat)).await;
        if refused {
            stop_failed(&mut client, "running").await;
            without_errors(&mut events, &session.chat);
            assert_eq!(listed(&session).len(), 1, "a refused cancel keeps it");
        } else {
            session.wait_until_queued(0).await;
        }
        session.live.not_ready.store(false, Ordering::SeqCst);
        let mut sends = vec!["work"];
        if refused {
            session.wait_until_sent(2).await;
            sends.push("queued in the app");
        }
        session.wait_until_queued(0).await;
        assert_eq!(session.agent_got(), sends, "refused: {refused}");
    }
}

/// A Stop the agent refuses reaches every device on the session, plain or
/// enhanced, as one warning and the turn restated as running. Nothing goes
/// to another chat, no legacy error goes out and the transcript is
/// unchanged. Stop again ends the turn `cancelled` once, with no notice.
#[tokio::test]
async fn a_refused_cancel_warns_each_device_once_and_stop_again_ends_the_turn() {
    let session = Session::new().await;
    let (mut plain, mut enhanced) = (session.client(), forms_client(&session));
    let mut elsewhere = session.client_of(&session.another_chat().await);
    session.busy().await;
    let manager = &session.ctx.chat.chat_manager;
    let transcript = manager.get_messages(&session.chat).await.len();
    session.live.refuse_interrupt.store(true, Ordering::SeqCst);
    let mut events = session.ctx.core.broadcast.subscribe();

    session.send(&plain, cancel(&session.chat)).await;
    let warning = stop_failed(&mut plain, "running").await;
    assert_eq!(warning["params"]["sessionId"], session.chat.as_str());
    assert_eq!(stop_failed(&mut enhanced, "running").await, warning);
    assert!(!elsewhere.got(notice), "another chat was warned");
    without_errors(&mut events, &session.chat);
    let after = manager.get_messages(&session.chat).await.len();
    assert_eq!(after, transcript, "the failed Stop entered the transcript");

    session.live.refuse_interrupt.store(false, Ordering::SeqCst);
    session.send(&enhanced, cancel(&session.chat)).await;
    session.live.end_turn(&session.chat, "interrupted");
    for client in [&mut plain, &mut enhanced] {
        client.take(ended("cancelled")).await;
        assert_eq!(client.arrivals(idle).len(), 1);
        assert_eq!(
            client.arrivals(notice).len(),
            1,
            "the retry raised a notice"
        );
    }
}

#[tokio::test]
async fn a_delayed_stop_failure_does_not_warn_a_later_turn() {
    let session = Session::new().await;
    let hub = &session.ctx.chat.facade_hub;
    let mut client = session.client();
    let idle = hub.foreground_turn(&session.chat);
    session.busy().await;
    let first = hub.foreground_turn(&session.chat);
    session.finish_turn();
    session.busy().await;
    assert!(session.ctx.chat.chat_manager.is_chat_working(&session.chat));
    hub.report_failed_stop(&session.chat, &idle);
    hub.report_failed_stop(&session.chat, &first);
    assert!(!client.got(notice));
}
