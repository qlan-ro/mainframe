//! Withdrawing prompts: `session/cancel`, `$/cancel_request`, queue edits
//! from another device and Stop.

use std::time::Duration;

use mainframe_adapter_claude::session::INTERRUPT_FALLBACK;
use mainframe_runtime::test_support::poll_until;
use serde_json::{Value, json};

use super::tests::{Session, answered_with, prompt};

pub(super) fn cancel(session: &str) -> Value {
    json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": session } })
}

fn cancel_request(id: i64) -> Value {
    json!({ "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": id } })
}

pub(super) fn withdrawn(reply: &Value) -> (Value, Value) {
    let error = &reply["error"];
    (
        error["code"].clone(),
        error["data"]["_mainframe.dev"]["withdrawn"].clone(),
    )
}

/// ACP: `session/cancel` covers the work and the prompts received before it
/// that are not inserted. A session several devices share stops for all of
/// them. Prompts sent after the cancel wait for the cancelled turn to end,
/// then run in the order they came, with no queue resume.
#[tokio::test]
async fn session_cancel_withdraws_every_device_s_earlier_prompts_and_later_ones_run() {
    let session = Session::new().await;
    let (mut client, mut other_device) = (session.client(), session.client());
    session
        .send(&client, prompt(1, &session.chat, "work"))
        .await;
    let started = client.reply(1).await;
    session
        .send(&client, prompt(2, &session.chat, "held"))
        .await;
    session
        .send(&other_device, prompt(7, &session.chat, "theirs"))
        .await;
    session.wait_until_queued(2).await;

    session.send(&client, cancel(&session.chat)).await;
    session
        .send(&other_device, prompt(8, &session.chat, "their next"))
        .await;
    session
        .send(&client, prompt(3, &session.chat, "later"))
        .await;
    let cancelled = (json!(-32800), json!("session_cancel"));
    assert_eq!(withdrawn(&client.reply(2).await), cancelled);
    assert_eq!(withdrawn(&other_device.reply(7).await), cancelled);
    assert_eq!(
        started["result"],
        answered_with(&session.inserted("work").await[0])
    );
    assert!(client.unanswered(3) && other_device.unanswered(8));

    session.finish_turn();
    let their_next = other_device.reply(8).await;
    assert_eq!(
        their_next["result"],
        answered_with(&session.inserted("their next").await[0])
    );
    session.finish_turn();
    let later = client.reply(3).await;
    assert_eq!(
        later["result"],
        answered_with(&session.inserted("later").await[0])
    );
    assert!(session.inserted("held").await.is_empty());
    assert!(session.inserted("theirs").await.is_empty());
    assert_eq!(session.agent_got(), ["work", "their next", "later"]);
}

/// A `session/cancel` from a connection the session is not active on is
/// ignored, so it cannot stop another device's work.
#[tokio::test]
async fn a_cancel_from_a_connection_without_the_session_changes_nothing() {
    let session = Session::new().await;
    let mut client = session.client();
    let stranger = session.client();
    stranger.connection.deactivate(&session.chat);
    session.busy().await;
    session
        .send(&client, prompt(2, &session.chat, "next"))
        .await;
    session.wait_until_queued(1).await;

    session.send(&stranger, cancel(&session.chat)).await;
    session.finish_turn();
    let reply = client.reply(2).await;
    assert_eq!(
        reply["result"],
        answered_with(&session.inserted("next").await[0])
    );
    assert_eq!(session.agent_got(), ["work", "next"]);
}

/// Request ids are per connection: another device's prompt under the same
/// id is not the one withdrawn.
#[tokio::test]
async fn a_cancel_request_withdraws_only_its_own_prompt_held_or_still_arriving() {
    let session = Session::new().await;
    let (mut client, mut other_device) = (session.client(), session.client());
    session.busy().await;
    session
        .send(&other_device, prompt(5, &session.chat, "theirs"))
        .await;
    session
        .send(&client, prompt(5, &session.chat, "held"))
        .await;
    session.wait_until_queued(2).await;
    session.send(&client, cancel_request(99)).await;
    session.send(&client, cancel_request(5)).await;
    let cancelled = (json!(-32800), json!("request_cancel"));
    assert_eq!(withdrawn(&client.reply(5).await), cancelled);

    session
        .send(&client, prompt(6, &session.chat, "arriving"))
        .await;
    session.send(&client, cancel_request(6)).await;
    assert_eq!(withdrawn(&client.reply(6).await), cancelled);

    session.finish_turn();
    let theirs = other_device.reply(5).await;
    assert_eq!(
        theirs["result"],
        answered_with(&session.inserted("theirs").await[0])
    );
    assert!(session.inserted("held").await.is_empty());
    assert!(session.inserted("arriving").await.is_empty());
    assert_eq!(session.agent_got(), ["work", "theirs"]);
}

/// A prompt sent after a cancel waits for the cancelled turn to end; a
/// `$/cancel_request` meanwhile withdraws it, and it never runs.
#[tokio::test]
async fn a_prompt_waiting_behind_a_cancel_can_still_be_withdrawn() {
    let session = Session::new().await;
    let mut client = session.client();
    session.busy().await;
    session.send(&client, cancel(&session.chat)).await;
    session
        .send(&client, prompt(3, &session.chat, "later"))
        .await;
    // Let its admission reach the session's gate, which the Stop holds.
    for _ in 0..3 {
        tokio::task::yield_now().await;
    }

    session.send(&client, cancel_request(3)).await;
    session.finish_turn();
    let cancelled = (json!(-32800), json!("request_cancel"));
    assert_eq!(withdrawn(&client.reply(3).await), cancelled);
    assert!(session.inserted("later").await.is_empty());
    assert_eq!(session.agent_got(), ["work"]);
}

/// An unresponsive Claude turn ends only on the SIGINT that follows its
/// Stop, so a prompt sent meanwhile is not queued behind that turn.
#[tokio::test]
async fn a_prompt_sent_after_a_cancel_waits_out_the_agent_s_interrupt_fallback() {
    let session = Session::new().await;
    let mut client = session.client();
    session.busy().await;
    session.send(&client, cancel(&session.chat)).await;
    session
        .send(&client, prompt(2, &session.chat, "later"))
        .await;
    let manager = &session.ctx.chat.chat_manager;
    let queued = async || !manager.get_queued_for_chat(&session.chat).is_empty();
    let (settle, step) = (Duration::from_millis(100), Duration::from_millis(5));
    assert!(poll_until(settle, step, queued).await.is_err());
    tokio::time::pause();
    tokio::time::advance(INTERRUPT_FALLBACK + Duration::from_secs(1)).await;
    tokio::time::resume();
    assert!(poll_until(settle, step, queued).await.is_err());

    session.live.end_turn(&session.chat, "interrupted");
    let later = client.reply(2).await;
    assert_eq!(
        later["result"],
        answered_with(&session.inserted("later").await[0])
    );
    assert_eq!(session.agent_got(), ["work", "later"]);
}

/// Input queued without an ACP prompt, such as the app's own queued send,
/// is not withdrawn: the stopped queue keeps it until it resumes.
#[tokio::test]
async fn session_cancel_keeps_queued_input_that_is_not_an_acp_prompt() {
    let session = Session::new().await;
    let mut client = session.client();
    let manager = &session.ctx.chat.chat_manager;
    session.busy().await;
    manager
        .send_message(&session.chat, "queued in the app", None, None)
        .await
        .unwrap();
    session
        .send(&client, prompt(2, &session.chat, "held"))
        .await;
    session.wait_until_queued(2).await;

    session.send(&client, cancel(&session.chat)).await;
    let cancelled = (json!(-32800), json!("session_cancel"));
    assert_eq!(withdrawn(&client.reply(2).await), cancelled);
    assert_eq!(manager.get_queued_for_chat(&session.chat).len(), 1);

    session.finish_turn();
    manager
        .resume_maintenance_queue(&session.chat)
        .await
        .unwrap();
    session.wait_until_sent(2).await;
    assert_eq!(session.agent_got(), ["work", "queued in the app"]);
}

#[tokio::test]
async fn queue_edits_from_another_device_settle_the_waiting_prompts() {
    let session = Session::new().await;
    let mut client = session.client();
    client.connection.mark_notifications_opted_in();
    let manager = &session.ctx.chat.chat_manager;
    session.busy().await;
    session
        .send(&client, prompt(2, &session.chat, "first"))
        .await;
    session
        .send(&client, prompt(3, &session.chat, "second"))
        .await;
    session.wait_until_queued(2).await;
    let queued = manager.get_queued_for_chat(&session.chat);
    let (first, second) = (&queued[0].message_id, &queued[1].message_id);

    manager
        .edit_queued_message(&session.chat, first, "edited", None)
        .await
        .unwrap();
    assert!(
        manager
            .cancel_queued_message(&session.chat, second)
            .await
            .unwrap()
    );
    let removed = client.reply(3).await;
    assert_eq!(removed["error"]["code"], json!(-32800));
    let no_draft = json!({ "withdrawn": "removed" });
    assert_eq!(removed["error"]["data"]["_mainframe.dev"], no_draft);
    assert!(client.unanswered(2));

    session.finish_turn();
    assert_eq!(client.reply(2).await["result"], answered_with(first));
    assert_eq!(session.agent_got(), ["work", "edited"]);
}

/// The app's Stop is not `session/cancel`: it pauses the queue, and a held
/// prompt waits there for the queue to resume.
#[tokio::test]
async fn a_stop_keeps_held_prompts_waiting_until_the_queue_resumes() {
    let session = Session::new().await;
    let mut client = session.client();
    let manager = &session.ctx.chat.chat_manager;
    session.busy().await;
    session
        .send(&client, prompt(2, &session.chat, "next"))
        .await;
    session.wait_until_queued(1).await;

    manager.interrupt_chat(&session.chat).await.unwrap();
    session.finish_turn();
    tokio::task::yield_now().await;
    assert!(client.unanswered(2));
    assert_eq!(session.agent_got(), ["work"]);

    manager
        .resume_maintenance_queue(&session.chat)
        .await
        .unwrap();
    let reply = client.reply(2).await;
    assert_eq!(
        reply["result"],
        answered_with(&session.inserted("next").await[0])
    );
}
