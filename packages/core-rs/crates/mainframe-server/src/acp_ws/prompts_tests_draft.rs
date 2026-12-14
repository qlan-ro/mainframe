//! The draft a withdrawn queued prompt's `-32800` carries: the prompt as the
//! queue last held it, edits from another device included, for an owner that
//! opted into `queuedPrompts` and for no one else.

use serde_json::{Value, json};

use super::cancel_tests::cancel;
use super::tests::{Session, answered_with, prompt};

fn with_attachment(mut request: Value) -> Value {
    request["params"]["_meta"] = json!({ "_mainframe.dev": { "attachmentIds": ["att-1"] } });
    request
}

fn cancelled(reply: &Value) -> Value {
    assert_eq!(reply["error"]["code"], json!(-32800), "{reply}");
    reply["error"]["data"]["_mainframe.dev"].clone()
}

#[tokio::test]
async fn a_stop_returns_a_held_prompt_edited_elsewhere_as_its_owner_s_draft() {
    let session = Session::new().await;
    let (mut owner, mut plain) = (session.client(), session.client());
    owner.connection.mark_notifications_opted_in();
    let manager = &session.ctx.chat.chat_manager;
    session.busy().await;
    let sent = with_attachment(prompt(2, &session.chat, "as sent"));
    session.send(&owner, sent).await;
    session
        .send(&plain, prompt(7, &session.chat, "theirs"))
        .await;
    session.wait_until_queued(2).await;
    let queued = manager.get_queued_for_chat(&session.chat);
    let held = queued.iter().find(|q| q.content == "as sent").unwrap();
    manager
        .edit_queued_message(&session.chat, &held.message_id, "edited elsewhere", None)
        .await
        .unwrap();

    session.send(&plain, cancel(&session.chat)).await;
    let draft = json!({
        "content": "edited elsewhere",
        "attachmentIds": ["att-1"],
        "messageId": held.message_id,
        "timestamp": held.timestamp,
    });
    let owned = json!({ "withdrawn": "session_cancel", "draft": draft });
    assert_eq!(cancelled(&owner.reply(2).await), owned);
    let plain_reply = cancelled(&plain.reply(7).await);
    assert_eq!(plain_reply, json!({ "withdrawn": "session_cancel" }));
    assert!(manager.get_queued_for_chat(&session.chat).is_empty());

    session
        .send(&owner, prompt(3, &session.chat, "later"))
        .await;
    session.finish_turn();
    let later = owner.reply(3).await;
    assert_eq!(
        later["result"],
        answered_with(&session.inserted("later").await[0])
    );
    assert!(session.inserted("edited elsewhere").await.is_empty());
    assert!(session.inserted("as sent").await.is_empty());
    assert_eq!(session.agent_got(), ["work", "later"]);
}
