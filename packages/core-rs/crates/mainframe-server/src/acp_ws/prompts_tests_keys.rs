//! Idempotency keys: attempts share one submission and one message across
//! devices, lost replies and a restart.

use std::sync::Arc;
use std::time::Duration;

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
    let waited = mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(5),
        inserted,
    );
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
