//! Idempotency keys: attempts share one submission and one message across
//! devices, lost replies and a restart.

use std::sync::Arc;
use std::time::Duration;

use mainframe_runtime::test_support::poll_until;

use super::tests::{Session, answered_with, keyed};
use super::*;

#[tokio::test]
async fn attempts_with_one_key_from_two_devices_insert_once_and_share_the_answer() {
    let session = Session::new().await;
    let (mut phone, mut desktop) = (session.client(), session.client());
    session.busy().await;
    session
        .send(&phone, keyed(1, &session.chat, "next", "k1"))
        .await;
    session
        .send(&desktop, keyed(7, &session.chat, "next", "k1"))
        .await;
    session
        .send(&desktop, keyed(8, &session.chat, "next", "k2"))
        .await;
    session.wait_until_queued(2).await;

    session.finish_turn();
    let first = phone.reply(1).await;
    assert_eq!(desktop.reply(7).await["result"], first["result"]);
    session.finish_turn();
    let second = desktop.reply(8).await;
    let inserted = session.inserted("next").await;
    assert_eq!(inserted.len(), 2, "one message per key");
    assert_eq!(first["result"], answered_with(&inserted[0]));
    assert_eq!(second["result"], answered_with(&inserted[1]));

    session
        .send(&phone, keyed(2, &session.chat, "next", "k1"))
        .await;
    assert_eq!(phone.reply(2).await["result"], first["result"]);
    assert_eq!(session.agent_got(), ["work", "next", "next"]);
}

#[tokio::test]
async fn a_retry_after_a_lost_reply_or_a_restart_answers_with_the_first_message() {
    let session = Session::new().await;
    let gone = session.client();
    let mut client = session.client();
    session.busy().await;
    session
        .send(&gone, keyed(1, &session.chat, "next", "k1"))
        .await;
    session.wait_until_queued(1).await;
    session.ctx.chat.prompts.connection_closed(&gone.connection);
    session.finish_turn();
    let inserted = async || session.inserted("next").await.len() == 1;
    let waited = poll_until(Duration::from_secs(5), Duration::from_millis(5), inserted);
    waited
        .await
        .expect("the prompt is inserted with nobody waiting");
    let message = session.inserted("next").await.remove(0);

    session
        .send(&client, keyed(2, &session.chat, "next", "k1"))
        .await;
    assert_eq!(client.reply(2).await["result"], answered_with(&message));
    let chats = &session.ctx.chat;
    let restarted = PromptDesk::for_chats(chats.chat_manager.clone(), chats.facade_hub.clone());
    let restarted = Arc::new(restarted);
    let retry = serde_json::from_value(keyed(3, &session.chat, "next", "k1")).unwrap();
    restarted.prompt(retry, &client.connection, session.ctx.clone());
    assert_eq!(client.reply(3).await["result"], answered_with(&message));
    assert_eq!(session.agent_got(), ["work", "next"]);
}

#[tokio::test]
async fn a_message_sent_as_the_app_restarts_is_refused_unread_and_goes_out_once_on_the_next_try() {
    let session = Session::new().await;
    let mut phone = session.client();
    let manager = &session.ctx.chat.chat_manager;
    manager.hold_work(Duration::from_secs(30));
    session
        .send(&phone, keyed(1, &session.chat, "next", "k1"))
        .await;
    let error = phone.reply(1).await["error"].take();
    assert_eq!(error["data"]["_mainframe.dev"]["neverDelivered"], true);
    let reason = "Mainframe is restarting to finish an update. Send the message again in a moment.";
    assert_eq!(error["data"]["_mainframe.dev"]["reason"], reason);
    assert!(session.agent_got().is_empty());
    assert!(manager.working_sessions().unwrap().is_empty());

    manager.release_work();
    session
        .send(&phone, keyed(2, &session.chat, "next", "k1"))
        .await;
    phone.reply(2).await;
    assert_eq!(session.agent_got(), ["next"]);
}

#[tokio::test]
async fn a_message_queued_as_the_app_restarts_waits_for_the_restart_to_be_called_off() {
    let session = Session::new().await;
    let manager = &session.ctx.chat.chat_manager;
    session.busy().await;
    session
        .send(&session.client(), keyed(1, &session.chat, "next", "k1"))
        .await;
    session.wait_until_queued(1).await;
    manager.hold_work(Duration::from_secs(30));
    session.finish_turn();
    let sent = async || session.agent_got() != ["work"];
    let waited = poll_until(Duration::from_millis(200), Duration::from_millis(10), sent).await;
    assert!(waited.is_err(), "the message went out during the hold");
    manager.release_work();
    session.wait_until_sent(2).await;
}
