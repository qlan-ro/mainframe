//! What a `session/cancel` reports and leaves in the app's queue when it
//! stops nothing: no turn it did not end is reported cancelled, nothing
//! queued behind it stalls, and the queue stays as it was.

use std::sync::atomic::Ordering;

use mainframe_adapter_api::AdapterError;
use serde_json::{Value, json};

use super::cancel_tests::{cancel, withdrawn};
use super::interaction_tests::stop_reported_failed;
use super::tests::{Session, answered_with, prompt};

/// Whether `frame` is an idle `state_update`.
pub(super) fn idle(frame: &Value) -> bool {
    let update = &frame["params"]["update"];
    update["sessionUpdate"] == "state_update" && update["state"] == "idle"
}

/// Whether `frame` is the idle `state_update` that ends a turn with `reason`.
pub(super) fn ended(reason: &str) -> impl Fn(&Value) -> bool + '_ {
    move |frame: &Value| idle(frame) && frame["params"]["update"]["stopReason"] == reason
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
    let mut events = session.ctx.core.broadcast.subscribe();

    session.send(&client, cancel(&session.chat)).await;
    stop_reported_failed(&mut events, &session.chat).await;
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

/// A refused cancel withdraws the prompts held before it, a command and a
/// linked file among them, and never gives them back. The pause the queue
/// already had stays as it was, and the input it holds goes out once, on
/// Resume.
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
    stop_reported_failed(&mut events, &session.chat).await;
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
        let client = session.client();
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
            stop_reported_failed(&mut events, &session.chat).await;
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
