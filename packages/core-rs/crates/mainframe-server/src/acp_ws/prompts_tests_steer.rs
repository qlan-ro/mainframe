//! Steers the agent holds as stdin lines (Claude): inserted only when the
//! agent replays them, and never reported inserted when its process ends
//! first.

use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_types::acp::prompt::PROMPT_REFUSED;
use serde_json::{Value, json};

use super::cancel_tests::{cancel, withdrawn};
use super::tests::{Session, answered_with, keyed, prompt};

const TEXT: &str = "check the logs too";

fn steer_only(id: i64, session: &str, key: &str) -> Value {
    let mut request = keyed(id, session, TEXT, key);
    request["params"]["_meta"] = json!({ "_mainframe.dev": { "delivery": "steer_only" } });
    request
}

/// A running turn with steer `2` written to the agent and not yet read; the
/// uuid the agent replays when it reads it.
async fn held_steer(session: &Session, client: &super::tests::Client) -> String {
    session.live.replay_ack.store(true, Ordering::SeqCst);
    session.busy().await;
    session
        .send(client, steer_only(2, &session.chat, "k1"))
        .await;
    let steered = async || session.live.steered().len() == 1;
    let waited = mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(5),
        steered,
    );
    waited.await.expect("the agent takes the steer");
    let (_, _, uuid) = session.live.steered().remove(0);
    uuid.expect("a steer names its input")
}

fn uncertain(reply: &Value) -> bool {
    let error = &reply["error"];
    error["code"] == json!(PROMPT_REFUSED)
        && error["data"]["_mainframe.dev"]
            .get("neverDelivered")
            .is_none()
}

/// The agent's process ends before it reads the steer: the line may be lost
/// with it, and its transcript will not show the message. The prompt is
/// refused as unconfirmed, the message leaves the conversation, and a retry
/// under the same key is not told it went in, nor sent again by itself.
#[tokio::test]
async fn a_steer_the_agent_never_replayed_before_exiting_is_unconfirmed() {
    let session = Session::new().await;
    let mut client = session.client();
    held_steer(&session, &client).await;
    session
        .send(&client, prompt(4, &session.chat, "later"))
        .await;
    session.wait_until_queued(2).await;
    assert!(client.unanswered(2));

    session.live.sink(&session.chat).on_exit(Some(1));
    let reply = client.reply(2).await;
    assert!(uncertain(&reply), "{reply}");
    assert!(session.inserted(TEXT).await.is_empty());
    // The steer's ref goes; the queue the daemon keeps outlives the process.
    session.wait_until_queued(1).await;
    let manager = &session.ctx.chat.chat_manager;
    assert_eq!(
        manager.get_queued_for_chat(&session.chat)[0].content,
        "later"
    );
    assert!(client.unanswered(4));

    session
        .send(&client, steer_only(3, &session.chat, "k1"))
        .await;
    let retry = client.reply(3).await;
    assert!(retry.get("result").is_none(), "{retry}");
    assert_eq!(session.live.steered().len(), 1);
    assert_eq!(session.agent_got(), ["work"]);
}

/// A steer the agent replayed is in its transcript: the process ending
/// afterwards leaves it inserted.
#[tokio::test]
async fn a_replayed_steer_stays_inserted_when_the_agent_exits() {
    let session = Session::new().await;
    let mut client = session.client();
    let uuid = held_steer(&session, &client).await;
    let sink = session.live.sink(&session.chat);
    sink.on_queued_processed(&uuid);
    let reply = client.reply(2).await;
    let inserted = session.inserted(TEXT).await;
    assert_eq!(reply["result"], answered_with(&inserted[0]));

    sink.on_exit(Some(1));
    assert_eq!(session.inserted(TEXT).await, inserted);
}

/// A `session/cancel` the agent could not confirm for the steer, then the
/// process ends: the cancel decides the answer, and nothing is inserted.
#[tokio::test]
async fn a_cancel_then_an_exit_withdraws_an_unread_steer() {
    let session = Session::new().await;
    let mut client = session.client();
    held_steer(&session, &client).await;
    session.send(&client, cancel(&session.chat)).await;
    session.live.sink(&session.chat).on_exit(None);
    let reply = client.reply(2).await;
    assert_eq!(
        withdrawn(&reply),
        (json!(-32800), json!("session_cancel")),
        "{reply}"
    );
    assert!(session.inserted(TEXT).await.is_empty());
}
