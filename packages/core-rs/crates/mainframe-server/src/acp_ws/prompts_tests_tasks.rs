//! The first message that goes into a chat starts the task the chat is for,
//! whichever way it goes in. One that never does leaves the task alone.

use std::sync::atomic::Ordering;

use mainframe_types::events::DaemonEvent;
use serde_json::{Value, json};
use tokio::sync::broadcast::Receiver;

use super::cancel_tests::cancel;
use super::tests::{Client, Session, keyed, prompt};

/// Links the chat to an open task, as if none of its messages had started it.
async fn link(session: &Session) {
    let chat = session.chat.clone();
    let linked = session.ctx.core.db.call(move |db| {
        let sql = db.connection();
        sql.execute_batch(
            "INSERT INTO todos
               (id, number, project_id, title, status, type, created_at, updated_at)
             SELECT 't1', 1, 'p1', 'T', 'open', 'bug', 'then', 'then'
             WHERE NOT EXISTS (SELECT 1 FROM todos);
             UPDATE todos SET status = 'open'",
        )?;
        let link = "UPDATE chats SET task_key = 'todo:t1', task_started_at = NULL WHERE id = ?";
        sql.execute(link, [&chat])?;
        Ok(())
    });
    linked.await.unwrap();
    session.ctx.chat.chat_manager.show_task_link(&session.chat);
}

async fn status(session: &Session) -> String {
    let read = session.ctx.core.db.call(|db| {
        let sql = "SELECT status FROM todos WHERE id = 't1'";
        Ok(db.connection().query_row(sql, [], |row| row.get(0))?)
    });
    read.await.unwrap()
}

/// How many times clients were told that the task started.
fn told(events: &mut Receiver<DaemonEvent>) -> usize {
    let mut marks = std::collections::BTreeSet::new();
    while let Ok(event) = events.try_recv() {
        if let DaemonEvent::ChatUpdated { chat, .. } = event {
            marks.extend(chat.task_started_at);
        }
    }
    marks.len()
}

fn steer(id: i64, session: &Session) -> Value {
    let mut request = prompt(id, &session.chat, "steer");
    request["params"]["_meta"] = json!({ "_mainframe.dev": { "delivery": "steer_only" } });
    request
}

async fn answered(client: &mut Client, id: i64) {
    let reply = client.reply(id).await;
    assert!(reply.get("result").is_some(), "{reply}");
}

#[tokio::test]
async fn a_direct_prompt_starts_the_task_once_and_every_client_is_told() {
    let session = Session::new().await;
    let mut client = session.client();
    link(&session).await;
    let mut events = session.ctx.core.broadcast.subscribe();
    session.send(&client, prompt(1, &session.chat, "go")).await;
    answered(&mut client, 1).await;
    assert_eq!(status(&session).await, "in_progress");
    assert_eq!(told(&mut events), 1);

    let reopen = session.ctx.core.db.call(|db| {
        let sql = "UPDATE todos SET status = 'open' WHERE id = 't1'";
        Ok(db.connection().execute(sql, [])?)
    });
    reopen.await.unwrap();
    session.finish_turn();
    session.send(&client, prompt(2, &session.chat, "on")).await;
    answered(&mut client, 2).await;
    assert_eq!(
        status(&session).await,
        "open",
        "only the first one moves it"
    );
}

/// Claude's queue confirms a held message by its replay, others as they send it.
#[tokio::test]
async fn a_held_prompt_starts_the_task_when_it_goes_in_and_a_withdrawn_one_never() {
    for replays in [false, true] {
        let session = Session::new().await;
        let mut client = session.client();
        session.live.replay_ack.store(replays, Ordering::SeqCst);
        session.busy().await;
        link(&session).await;
        session.send(&client, prompt(1, &session.chat, "a")).await;
        session.wait_until_queued(1).await;
        session.send(&client, cancel(&session.chat)).await;
        assert!(client.reply(1).await.get("error").is_some());
        session.finish_turn();
        assert_eq!(status(&session).await, "open", "withdrawn, {replays}");

        session.busy().await;
        link(&session).await;
        session.send(&client, prompt(2, &session.chat, "b")).await;
        session.wait_until_queued(1).await;
        assert_eq!(status(&session).await, "open", "still held, {replays}");
        session.finish_turn();
        answered(&mut client, 2).await;
        assert_eq!(status(&session).await, "in_progress", "sent, {replays}");
    }
}

#[tokio::test]
async fn a_steer_starts_the_task_when_the_agent_has_it() {
    for replays in [false, true] {
        let session = Session::new().await;
        let mut client = session.client();
        session.live.replay_ack.store(replays, Ordering::SeqCst);
        session.busy().await;
        link(&session).await;
        session.send(&client, steer(1, &session)).await;
        if replays {
            session.wait_until_queued(1).await;
            assert_eq!(status(&session).await, "open", "not read yet");
            let (_, _, uuid) = session.live.steered().remove(0);
            let sink = session.live.sink(&session.chat);
            sink.on_queued_processed(&uuid.unwrap());
        }
        answered(&mut client, 1).await;
        assert_eq!(status(&session).await, "in_progress", "{replays}");
    }
}

/// The daemon stopped after the message went in and before the task moved.
#[tokio::test]
async fn a_retry_that_finds_its_message_starts_the_task_without_sending_again() {
    let session = Session::new().await;
    let mut client = session.client();
    let send = |id| keyed(id, &session.chat, "go", "k1");
    session.send(&client, send(1)).await;
    answered(&mut client, 1).await;
    link(&session).await;
    let desk = super::PromptDesk::for_chats(
        session.ctx.chat.chat_manager.clone(),
        session.ctx.chat.facade_hub.clone(),
    );
    let retry = serde_json::from_value(send(2)).unwrap();
    std::sync::Arc::new(desk).prompt(retry, &client.connection, session.ctx.clone());
    answered(&mut client, 2).await;
    assert_eq!(status(&session).await, "in_progress");
    assert_eq!(session.agent_got(), ["go"]);
}
