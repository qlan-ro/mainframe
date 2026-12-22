//! `session/delete` with prompts pending: every one not inserted is
//! withdrawn as closed, from every connection, in order with the session's
//! admissions.

use serde_json::{Value, json};

use super::cancel_tests::withdrawn;
use super::close_tests::inline_code;
use super::tests::{Session, prompt};

pub(super) fn delete(id: i64, session: &str) -> Value {
    json!({
        "jsonrpc": "2.0", "id": id, "method": "session/delete",
        "params": { "sessionId": session },
    })
}

#[tokio::test]
async fn deleting_withdraws_every_waiting_prompt_as_closed_on_every_connection() {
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

    session.send(&client, delete(3, &session.chat)).await;
    let closed = (json!(-32800), json!("closed"));
    assert_eq!(withdrawn(&client.reply(2).await), closed);
    assert_eq!(withdrawn(&other_device.reply(7).await), closed);
    assert!(client.unanswered(3));

    session.finish_turn();
    assert_eq!(client.reply(3).await["result"], json!({}));
    let late = session
        .send(&other_device, prompt(8, &session.chat, "late"))
        .await;
    assert_eq!(inline_code(late), json!(-32002));
    assert!(session.inserted("mine").await.is_empty());
    assert!(session.inserted("theirs").await.is_empty());
    assert_eq!(session.agent_got(), ["work"]);
}

/// A delete that arrives while a resume still holds the session's queue
/// also covers a prompt sent as the resume lands, ahead of the delete's turn.
#[tokio::test]
async fn a_delete_behind_a_resume_covers_a_prompt_sent_as_the_resume_lands() {
    let session = Session::new().await;
    let mut client = session.client();
    client.connection.deactivate(&session.chat);
    let queue = client.connection.session_prompt_lock(&session.chat);
    let resuming = queue.lock_owned().await;

    session.send(&client, delete(3, &session.chat)).await;
    client.connection.activate(&session.chat);
    session
        .send(&client, prompt(4, &session.chat, "between"))
        .await;
    drop(resuming);
    assert_eq!(client.reply(3).await["result"], json!({}));
    let closed = (json!(-32800), json!("closed"));
    assert_eq!(withdrawn(&client.reply(4).await), closed);
    assert!(session.inserted("between").await.is_empty());
}
