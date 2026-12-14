//! A Stop on a held prompt whose sender is gone (a phone killed, a desktop
//! reloaded): nobody can take the withdrawal, so the prompt stays in the
//! queue, paused as stopped on every device, and goes out only when someone
//! resumes it. It holds no later prompt up, and a retry of its key gets the
//! withdrawal it missed.

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};

use super::PromptDesk;
use super::cancel_tests::{cancel, withdrawn};
use super::close_tests::close;
use super::delete_tests::delete;
use super::stop_tests::stop_failed;
use super::tests::{Client, Session, answered_with, keyed, prompt};

/// The queue as clients see it: each prompt's text and pause reason.
fn queue_of(session: &Session) -> Vec<(String, Option<String>)> {
    let manager = &session.ctx.chat.chat_manager;
    let rows = manager.get_queued_for_chat(&session.chat).into_iter();
    rows.map(|row| (row.content, row.pause_reason)).collect()
}

fn stopped(text: &str) -> Vec<(String, Option<String>)> {
    vec![(text.to_owned(), Some("Stopped".to_owned()))]
}

/// A device that opted into `queuedPrompts`, so a withdrawal brings its draft.
fn device(session: &Session) -> Client {
    let client = session.client();
    client.connection.mark_notifications_opted_in();
    client
}

/// `client` goes away as its socket closes.
fn leave(session: &Session, client: &Client) {
    session
        .ctx
        .chat
        .prompts
        .connection_closed(&client.connection);
}

/// Waits for `client`'s prompt `id`, sent after a Stop, to be inserted: the
/// Stop has run by then.
async fn inserted_after_stop(session: &Session, client: &mut Client, id: i64, text: &str) {
    session.send(client, prompt(id, &session.chat, text)).await;
    let reply = client.reply(id).await;
    let message = session.inserted(text).await;
    assert_eq!(reply["result"], answered_with(&message[0]), "{reply}");
}

async fn phone_prompt_held(session: &Session, phone: &Client, request: Value) {
    session.busy().await;
    session.send(phone, request).await;
    session.wait_until_queued(1).await;
}

/// The phone's held prompt, parked by the desktop's Stop once the phone left.
async fn parked_by_stop(session: &Session, phone: &Client, desktop: &mut Client) {
    phone_prompt_held(session, phone, prompt(2, &session.chat, "from the phone")).await;
    leave(session, phone);
    session.send(desktop, cancel(&session.chat)).await;
    session.finish_turn();
}

/// `client` retries `request` against the desk directly, past the socket's
/// session checks.
fn retry_at_desk(session: &Session, client: &Client, request: Value) {
    let request = serde_json::from_value(request).unwrap();
    let ctx = session.ctx.clone();
    session
        .ctx
        .chat
        .prompts
        .prompt(request, &client.connection, ctx);
}

#[tokio::test]
async fn a_stop_keeps_the_prompt_of_a_sender_that_left_paused_until_someone_resumes_it() {
    let session = Session::new().await;
    let (phone, mut desktop) = (device(&session), session.client());
    let manager = &session.ctx.chat.chat_manager;
    let mut sent = prompt(2, &session.chat, "from the phone");
    sent["params"]["_meta"] = json!({ "_mainframe.dev": { "attachmentIds": ["att-1"] } });
    phone_prompt_held(&session, &phone, sent).await;
    leave(&session, &phone);

    session.send(&desktop, cancel(&session.chat)).await;
    session.finish_turn();
    inserted_after_stop(&session, &mut desktop, 3, "next").await;
    assert_eq!(queue_of(&session), stopped("from the phone"));
    let kept = &manager.get_queued_for_chat(&session.chat)[0];
    assert_eq!(kept.attachment_ids, Some(vec!["att-1".to_owned()]));

    session
        .send(&desktop, prompt(4, &session.chat, "after that"))
        .await;
    session.finish_turn();
    let after = desktop.reply(4).await;
    let message = session.inserted("after that").await;
    assert_eq!(after["result"], answered_with(&message[0]), "held up");
    session.finish_turn();
    assert_eq!(queue_of(&session), stopped("from the phone"));
    assert_eq!(session.agent_got(), ["work", "next", "after that"]);

    manager
        .resume_maintenance_queue(&session.chat)
        .await
        .unwrap();
    session.wait_until_sent(4).await;
    assert_eq!(session.agent_got()[3], "from the phone");
    session.wait_until_queued(0).await;
}

#[tokio::test]
async fn a_refused_stop_keeps_the_prompt_of_a_sender_that_left_and_holds_nothing_up() {
    let session = Session::new().await;
    let (phone, mut desktop) = (device(&session), session.client());
    phone_prompt_held(&session, &phone, prompt(2, &session.chat, "from the phone")).await;
    leave(&session, &phone);
    session
        .live
        .refuse_interrupt
        .store(true, std::sync::atomic::Ordering::SeqCst);

    session.send(&desktop, cancel(&session.chat)).await;
    stop_failed(&mut desktop, "running").await;
    session
        .send(&desktop, prompt(3, &session.chat, "later"))
        .await;
    session.finish_turn();
    let later = desktop.reply(3).await;
    assert_eq!(
        later["result"],
        answered_with(&session.inserted("later").await[0])
    );
    session.finish_turn();
    assert_eq!(session.agent_got(), ["work", "later"]);
    assert_eq!(queue_of(&session), stopped("from the phone"));
    assert!(session.inserted("from the phone").await.is_empty());
}

/// The sender was there when the Stop arrived and left while the Stop waited
/// behind an admission: the prompt is kept, not withdrawn to nobody.
#[tokio::test]
async fn a_sender_that_leaves_while_the_stop_waits_its_turn_keeps_its_prompt() {
    let session = Session::new().await;
    let (phone, mut desktop) = (device(&session), session.client());
    phone_prompt_held(&session, &phone, prompt(2, &session.chat, "from the phone")).await;
    let ahead = session.ctx.chat.prompts.enter_gate(&session.chat);
    let ahead = ahead.guard().await;

    session.send(&desktop, cancel(&session.chat)).await;
    leave(&session, &phone);
    drop(ahead);
    session.finish_turn();
    inserted_after_stop(&session, &mut desktop, 3, "next").await;
    assert_eq!(queue_of(&session), stopped("from the phone"));
}

/// A turn that ends on its own while a Stop waits behind an admission
/// releases none of the prompts the Stop withdraws.
#[tokio::test]
async fn a_turn_ending_while_the_stop_waits_its_turn_releases_no_withdrawn_prompt() {
    let session = Session::new().await;
    let mut desktop = session.client();
    phone_prompt_held(&session, &desktop, prompt(2, &session.chat, "held")).await;
    let ahead = session.ctx.chat.prompts.enter_gate(&session.chat);
    let ahead = ahead.guard().await;

    session.send(&desktop, cancel(&session.chat)).await;
    session.finish_turn();
    let released = mainframe_runtime::test_support::poll_until(
        Duration::from_millis(500),
        Duration::from_millis(5),
        async || session.agent_got().len() > 1,
    );
    assert!(released.await.is_err(), "the turn's end released a prompt");
    drop(ahead);
    let cancelled = (json!(-32800), json!("session_cancel"));
    assert_eq!(withdrawn(&desktop.reply(2).await), cancelled);
    assert_eq!(session.agent_got(), ["work"]);
}

/// The sender comes back and retries the key: it gets the withdrawal it
/// missed, with the queue's copy, edits from another device included, and
/// the prompt leaves the queue without going out. A restarted daemon does
/// the same.
#[tokio::test]
async fn a_retry_of_a_set_aside_prompt_gets_its_withdrawal_and_the_edited_draft() {
    for restarted in [false, true] {
        let session = Session::new().await;
        let (phone, mut desktop) = (device(&session), session.client());
        let sent = keyed(2, &session.chat, "from the phone", "k1");
        phone_prompt_held(&session, &phone, sent).await;
        leave(&session, &phone);
        session.send(&desktop, cancel(&session.chat)).await;
        session.finish_turn();
        inserted_after_stop(&session, &mut desktop, 3, "next").await;
        let manager = &session.ctx.chat.chat_manager;
        let kept = manager.get_queued_for_chat(&session.chat).remove(0);
        manager
            .edit_queued_message(&session.chat, &kept.message_id, "edited", None)
            .await
            .unwrap();
        assert_eq!(queue_of(&session), stopped("edited"));

        let mut back = device(&session);
        let retry = keyed(5, &session.chat, "from the phone", "k1");
        if restarted {
            let chats = &session.ctx.chat;
            let desk = PromptDesk::for_chats(chats.chat_manager.clone(), chats.facade_hub.clone());
            let retry = serde_json::from_value(retry).unwrap();
            Arc::new(desk).prompt(retry, &back.connection, session.ctx.clone());
        } else {
            session.send(&back, retry).await;
        }
        let reply = back.reply(5).await;
        let error = &reply["error"]["data"]["_mainframe.dev"];
        assert_eq!(reply["error"]["code"], json!(-32800), "{reply}");
        assert_eq!(error["withdrawn"], "session_cancel");
        assert_eq!(error["draft"]["content"], "edited");
        assert_eq!(error["draft"]["messageId"], kept.message_id.as_str());
        assert!(queue_of(&session).is_empty(), "restarted: {restarted}");
        assert_eq!(session.agent_got(), ["work", "next"]);
    }
}

/// A parked prompt someone removes is gone for good: Resume sends nothing.
#[tokio::test]
async fn a_removed_parked_prompt_stays_removed() {
    let session = Session::new().await;
    let (phone, mut desktop) = (device(&session), session.client());
    parked_by_stop(&session, &phone, &mut desktop).await;
    inserted_after_stop(&session, &mut desktop, 3, "next").await;
    let manager = &session.ctx.chat.chat_manager;
    let kept = manager.get_queued_for_chat(&session.chat).remove(0);
    let removed = manager.cancel_queued_message(&session.chat, &kept.message_id);
    assert!(removed.await.unwrap());

    manager
        .resume_maintenance_queue(&session.chat)
        .await
        .unwrap();
    session.finish_turn();
    assert!(queue_of(&session).is_empty());
    assert_eq!(session.agent_got(), ["work", "next"]);
}

/// Deleting the session deletes what a Stop parked and forgets the
/// session's keys once nothing waits on them.
#[tokio::test]
async fn deleting_the_session_drops_a_parked_prompt_and_its_keys() {
    let session = Session::new().await;
    let (phone, mut desktop) = (device(&session), session.client());
    parked_by_stop(&session, &phone, &mut desktop).await;
    let next = keyed(3, &session.chat, "next", "kn");
    session.send(&desktop, next).await;
    assert!(desktop.reply(3).await["result"].is_object());
    session.finish_turn();

    session.send(&desktop, delete(4, &session.chat)).await;
    assert_eq!(desktop.reply(4).await["result"], json!({}));
    assert!(queue_of(&session).is_empty());
    let mut back = session.client();
    retry_at_desk(&session, &back, keyed(5, &session.chat, "next", "kn"));
    let reply = back.reply(5).await;
    assert!(
        reply["result"].is_null(),
        "a deleted session answered: {reply}"
    );
    assert_eq!(session.agent_got(), ["work", "next"]);
}

#[tokio::test]
async fn closing_keeps_the_prompt_of_a_sender_that_left_for_the_next_resume() {
    let session = Session::new().await;
    let (phone, mut desktop) = (device(&session), session.client());
    phone_prompt_held(&session, &phone, prompt(2, &session.chat, "from the phone")).await;
    leave(&session, &phone);

    session.send(&desktop, close(3, &session.chat)).await;
    session.finish_turn();
    assert_eq!(desktop.reply(3).await["result"], json!({}));
    assert_eq!(queue_of(&session), stopped("from the phone"));
    assert_eq!(session.agent_got(), ["work"]);
}
