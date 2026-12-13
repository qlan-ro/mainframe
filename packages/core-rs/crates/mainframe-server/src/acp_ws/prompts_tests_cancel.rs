//! Withdrawing prompts: `session/cancel`, `$/cancel_request`, queue edits
//! from another device and Stop.

use serde_json::{Value, json};

use super::tests::{Session, answered_with, prompt};

fn cancel(session: &str) -> Value {
    json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": session } })
}

fn cancel_request(id: i64) -> Value {
    json!({ "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": id } })
}

fn withdrawn(reply: &Value) -> (Value, Value) {
    let error = &reply["error"];
    (
        error["code"].clone(),
        error["data"]["_mainframe.dev"]["withdrawn"].clone(),
    )
}

#[tokio::test]
async fn session_cancel_withdraws_earlier_held_prompts_and_spares_inserted_and_later_ones() {
    let session = Session::new().await;
    let mut client = session.client();
    let mut other_device = session.client();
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
        .send(&client, prompt(3, &session.chat, "later"))
        .await;
    let reply = client.reply(2).await;
    assert_eq!(withdrawn(&reply), (json!(-32800), json!("session_cancel")));
    assert_eq!(
        started["result"],
        answered_with(&session.inserted("work").await[0])
    );
    session.wait_until_queued(2).await;
    assert!(client.unanswered(3) && other_device.unanswered(7));

    // The Stop paused the queue, which still holds the other device's prompt.
    session.finish_turn();
    session
        .ctx
        .chat
        .chat_manager
        .resume_maintenance_queue(&session.chat)
        .await
        .unwrap();
    let reply = other_device.reply(7).await;
    assert_eq!(
        reply["result"],
        answered_with(&session.inserted("theirs").await[0])
    );
    session.finish_turn();
    let reply = client.reply(3).await;
    assert_eq!(
        reply["result"],
        answered_with(&session.inserted("later").await[0])
    );
    assert_eq!(session.agent_got(), ["work", "theirs", "later"]);
}

#[tokio::test]
async fn a_cancel_request_withdraws_its_prompt_held_or_still_arriving() {
    let session = Session::new().await;
    let mut client = session.client();
    session.busy().await;
    session
        .send(&client, prompt(5, &session.chat, "held"))
        .await;
    session.wait_until_queued(1).await;
    session.send(&client, cancel_request(99)).await;
    session.send(&client, cancel_request(5)).await;
    assert_eq!(
        withdrawn(&client.reply(5).await),
        (json!(-32800), json!("request_cancel"))
    );

    session
        .send(&client, prompt(6, &session.chat, "arriving"))
        .await;
    session.send(&client, cancel_request(6)).await;
    assert_eq!(
        withdrawn(&client.reply(6).await),
        (json!(-32800), json!("request_cancel"))
    );

    session.finish_turn();
    assert!(session.inserted("held").await.is_empty());
    assert!(session.inserted("arriving").await.is_empty());
    assert_eq!(session.agent_got(), ["work"]);
}

#[tokio::test]
async fn queue_edits_from_another_device_settle_the_waiting_prompts() {
    let session = Session::new().await;
    let mut client = session.client();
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
        .edit_queued_message(&session.chat, first, "edited")
        .await
        .unwrap();
    assert!(
        manager
            .cancel_queued_message(&session.chat, second)
            .await
            .unwrap()
    );
    assert_eq!(
        withdrawn(&client.reply(3).await),
        (json!(-32800), json!("removed"))
    );
    assert!(client.unanswered(2));

    session.finish_turn();
    assert_eq!(client.reply(2).await["result"], answered_with(first));
    assert_eq!(session.agent_got(), ["work", "edited"]);
}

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

    manager.interrupt_chat(&session.chat).await;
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
