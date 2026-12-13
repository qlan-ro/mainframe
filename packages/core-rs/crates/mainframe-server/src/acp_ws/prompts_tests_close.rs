//! `session/close` with prompts pending: every one not inserted is
//! withdrawn, the closing connection's as closed, and they are answered
//! whether the close succeeds or fails.

use serde_json::{Value, json};

use super::cancel_tests::withdrawn;
use super::tests::{Session, answered_with, prompt};

fn close(id: i64, session: &str) -> Value {
    json!({
        "jsonrpc": "2.0", "id": id, "method": "session/close",
        "params": { "sessionId": session },
    })
}

fn inline_code(reply: Option<String>) -> Value {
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

/// A turn that never reports its end fails the close, and the prompt the
/// close withdrew is still answered.
#[tokio::test]
async fn a_close_whose_turn_never_ends_fails_and_still_answers_its_prompts() {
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
    let failed = client.reply(3).await;
    assert_eq!(failed["error"]["code"], json!(-32603), "{failed}");
    assert_eq!(
        failed["error"]["message"],
        "internal error: session did not stop in time"
    );
    assert!(session.inserted("mine").await.is_empty());
}
