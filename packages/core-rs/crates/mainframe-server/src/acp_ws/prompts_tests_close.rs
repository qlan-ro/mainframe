//! `session/close` with prompts pending: every one not inserted is
//! withdrawn, the closing connection's as closed, and they are answered
//! whether the close succeeds or fails.

use std::time::Duration;

use serde_json::{Value, json};

use super::cancel_tests::withdrawn;
use super::tests::{Client, Session, answered_with, prompt};
use crate::acp_ws::turn_end::TURN_END_TIMEOUT;

pub(super) fn close(id: i64, session: &str) -> Value {
    json!({
        "jsonrpc": "2.0", "id": id, "method": "session/close",
        "params": { "sessionId": session },
    })
}

pub(super) fn inline_code(reply: Option<String>) -> Value {
    let reply: Value = serde_json::from_str(&reply.expect("an inline reply")).unwrap();
    reply["error"]["code"].clone()
}

#[tokio::test]
async fn closing_withdraws_every_held_prompt_and_replies_once_the_turn_ends() {
    let session = Session::new().await;
    let (mut client, mut other_device) = (session.client(), session.client());
    session.busy().await;
    session
        .send(&client, prompt(2, &session.chat, "mine"))
        .await;
    session
        .send(&other_device, prompt(7, &session.chat, "theirs"))
        .await;
    session.wait_until_queued(2).await;

    session.send(&client, close(3, &session.chat)).await;
    session
        .send(&other_device, prompt(8, &session.chat, "their next"))
        .await;
    let late = session
        .send(&client, prompt(4, &session.chat, "late"))
        .await;
    assert_eq!(inline_code(late), json!(-32002));
    let closed = (json!(-32800), json!("closed"));
    assert_eq!(withdrawn(&client.reply(2).await), closed);
    let cancelled = (json!(-32800), json!("session_cancel"));
    assert_eq!(withdrawn(&other_device.reply(7).await), cancelled);
    assert!(client.unanswered(3) && other_device.unanswered(8));

    session.finish_turn();
    assert_eq!(client.reply(3).await["result"], json!({}));
    let reply = other_device.reply(8).await;
    assert_eq!(
        reply["result"],
        answered_with(&session.inserted("their next").await[0])
    );
    assert!(session.inserted("mine").await.is_empty());
    assert!(session.inserted("theirs").await.is_empty());
    assert_eq!(session.agent_got(), ["work", "their next"]);
}

/// A close sent right behind a prompt, before the prompt reaches the
/// session's gate, still covers it and replies.
#[tokio::test]
async fn a_close_right_behind_a_prompt_withdraws_it_and_replies() {
    let session = Session::new().await;
    let mut client = session.client();
    session.busy().await;

    session
        .send(&client, prompt(2, &session.chat, "mine"))
        .await;
    session.send(&client, close(3, &session.chat)).await;
    let closed = (json!(-32800), json!("closed"));
    assert_eq!(withdrawn(&client.reply(2).await), closed);
    session.finish_turn();
    assert_eq!(client.reply(3).await["result"], json!({}));
    assert!(session.inserted("mine").await.is_empty());
    assert_eq!(session.agent_got(), ["work"]);
}

/// A close that arrives while a resume still holds the session's queue
/// closes what the resume reopens: a prompt sent once the session is active
/// again, ahead of the close's turn, is withdrawn and the close replies.
#[tokio::test]
async fn a_close_behind_a_resume_covers_a_prompt_sent_as_the_resume_lands() {
    let session = Session::new().await;
    let mut client = session.client();
    client.connection.deactivate(&session.chat);
    let queue = client.connection.session_prompt_lock(&session.chat);
    let resuming = queue.lock_owned().await;

    session.send(&client, close(3, &session.chat)).await;
    client.connection.activate(&session.chat);
    session
        .send(&client, prompt(4, &session.chat, "between"))
        .await;
    drop(resuming);
    assert_eq!(client.reply(3).await["result"], json!({}));
    let closed = (json!(-32800), json!("closed"));
    assert_eq!(withdrawn(&client.reply(4).await), closed);
    assert!(session.inserted("between").await.is_empty());
    assert!(!client.connection.is_active(&session.chat));
}

/// Closing a session that is not active on the connection is a no-op: it
/// cannot withdraw another device's prompts or stop the session.
#[tokio::test]
async fn closing_a_session_inactive_here_leaves_other_devices_alone() {
    let session = Session::new().await;
    let (mut client, mut stranger) = (session.client(), session.client());
    stranger.connection.deactivate(&session.chat);
    session.busy().await;
    session
        .send(&client, prompt(2, &session.chat, "next"))
        .await;
    session.wait_until_queued(1).await;

    session.send(&stranger, close(3, &session.chat)).await;
    assert_eq!(stranger.reply(3).await["result"], json!({}));
    session.finish_turn();
    let reply = client.reply(2).await;
    assert_eq!(
        reply["result"],
        answered_with(&session.inserted("next").await[0])
    );
}

/// The answer to `id`, letting the wait for the turn's end run out.
async fn outwait_turn_end(client: &mut Client, id: i64) -> Value {
    let answered = async || {
        if !client.unanswered(id) {
            return true;
        }
        tokio::time::pause();
        tokio::time::advance(TURN_END_TIMEOUT).await;
        tokio::time::resume();
        false
    };
    let step = Duration::from_millis(10);
    let waited =
        mainframe_runtime::test_support::poll_until(TURN_END_TIMEOUT * 100, step, answered);
    waited.await.expect("the wait runs out");
    client.reply(id).await
}

/// A turn that never reports its end fails the close. The prompt the close
/// withdrew is still answered, and the session stays active here, so the
/// close can be retried.
#[tokio::test]
async fn a_close_whose_turn_never_ends_fails_and_can_be_retried() {
    let session = Session::new().await;
    let mut client = session.client();
    session.busy().await;
    session
        .send(&client, prompt(2, &session.chat, "mine"))
        .await;
    session.wait_until_queued(1).await;

    session.send(&client, close(3, &session.chat)).await;
    let closed = (json!(-32800), json!("closed"));
    assert_eq!(withdrawn(&client.reply(2).await), closed);
    let failed = outwait_turn_end(&mut client, 3).await;
    assert_eq!(failed["error"]["code"], json!(-32603), "{failed}");
    assert_eq!(
        failed["error"]["message"],
        "internal error: session did not stop in time"
    );
    assert!(session.inserted("mine").await.is_empty());

    let next = session
        .send(&client, prompt(4, &session.chat, "after"))
        .await;
    assert!(next.is_none(), "the session is still active: {next:?}");
    session.send(&client, close(5, &session.chat)).await;
    assert_eq!(withdrawn(&client.reply(4).await), closed);
    session.finish_turn();
    assert_eq!(client.reply(5).await["result"], json!({}));
    let late = session
        .send(&client, prompt(6, &session.chat, "late"))
        .await;
    assert_eq!(inline_code(late), json!(-32002));
}
