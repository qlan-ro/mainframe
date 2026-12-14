//! What a `session/cancel` reports when it stops nothing: no turn it did not
//! end is reported cancelled, and nothing queued behind it stalls.

use std::sync::atomic::Ordering;

use serde_json::Value;

use super::cancel_tests::cancel;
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
