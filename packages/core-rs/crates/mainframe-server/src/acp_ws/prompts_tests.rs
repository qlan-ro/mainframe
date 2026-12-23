//! The prompt lifecycle end to end: frames in through `handle_inbound`, a
//! real `ChatManager` over a live stub session, answers out of the
//! connection channel.

use std::sync::Arc;
use std::time::Duration;

use mainframe_acp::DaemonInfo;
use mainframe_db::VendorStore;
use mainframe_types::chat::{ChatMessageType, MessageContent, NewChat};
use mainframe_types::content::LeafContent;
use serde_json::{Value, json};

pub(super) use super::test_client::Client;
use crate::acp_ws::dispatch::handle_inbound;
use crate::chat_test_support::{LiveStub, StubAdapter};
use crate::ctx::AppCtx;

pub(super) struct Session {
    pub(super) ctx: Arc<AppCtx>,
    pub(super) live: Arc<LiveStub>,
    pub(super) chat: String,
    _dir: tempfile::TempDir,
}

impl Session {
    pub(super) async fn new() -> Self {
        Self::on("claude").await
    }

    /// A Codex chat on the owner's Codex home whose session takes the Stop
    /// as Codex does.
    pub(super) async fn codex() -> Self {
        let session = Self::on("codex").await;
        let id = session.chat.clone();
        let owner = VendorStore::Owner;
        let stored = session
            .ctx
            .core
            .db
            .call(move |db| db.chats.select_vendor_store(&id, owner));
        stored.await.unwrap();
        let codex_stop = &session.live.codex_stop;
        codex_stop.store(true, std::sync::atomic::Ordering::SeqCst);
        session
    }

    /// A chat on an agent whose turns hold no queue in the app.
    pub(super) async fn without_turn_queue() -> Self {
        Self::on("plain").await
    }

    async fn on(adapter_id: &str) -> Self {
        let adapter = StubAdapter::live(adapter_id);
        let live = adapter.live.clone().unwrap();
        let ctx = AppCtx::test_ctx();
        ctx.core.adapter_registry.register(adapter);
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().to_string_lossy().into_owned();
        let project = ctx.core.db.call(move |db| db.projects.create(&path, None));
        let project_id = project.await.unwrap().id;
        let chat = NewChat {
            project_id,
            adapter_id: adapter_id.into(),
            ..Default::default()
        };
        let chat = ctx.chat.chat_manager.create_chat(chat).await.unwrap().id;
        Self {
            ctx,
            live,
            chat,
            _dir: dir,
        }
    }

    /// A connection the session is active on, as after its `session/resume`.
    pub(super) fn client(&self) -> Client {
        self.client_of(&self.chat)
    }

    /// A connection `chat` is active on.
    pub(super) fn client_of(&self, chat: &str) -> Client {
        let (_id, connection, rx) = self.ctx.chat.facade_hub.register("claude".into());
        connection.mark_negotiated();
        crate::chat_viewers::attach_facade(&self.ctx, &connection, chat);
        connection.activate(chat);
        Client::new(&self.ctx.chat.facade_hub, connection, rx)
    }

    /// Another chat in the same project, on the same adapter.
    pub(super) async fn another_chat(&self) -> String {
        let manager = &self.ctx.chat.chat_manager;
        let chat = manager.get_chat(&self.chat).unwrap();
        let other = NewChat {
            project_id: chat.project_id,
            adapter_id: chat.adapter_id,
            ..Default::default()
        };
        manager.create_chat(other).await.unwrap().id
    }

    /// Feeds `frame` to the connection's router; `Some` is an inline reply.
    pub(super) async fn send(&self, client: &Client, frame: Value) -> Option<String> {
        let daemon = DaemonInfo {
            version: "1.0.0".into(),
            heartbeat_interval_ms: 15_000,
            scratch_root: None,
        };
        handle_inbound(&frame.to_string(), &daemon, &self.ctx, &client.connection).await
    }

    /// A turn that runs until [`Self::finish_turn`].
    pub(super) async fn busy(&self) {
        let manager = &self.ctx.chat.chat_manager;
        manager
            .send_message(&self.chat, "work", None, None)
            .await
            .unwrap();
    }

    pub(super) fn finish_turn(&self) {
        self.live.end_turn(&self.chat, "success");
    }

    pub(super) async fn wait_until_queued(&self, count: usize) {
        let manager = &self.ctx.chat.chat_manager;
        let queued = async || manager.get_queued_for_chat(&self.chat).len() == count;
        let waited = mainframe_runtime::test_support::poll_until(
            Duration::from_secs(5),
            Duration::from_millis(5),
            queued,
        );
        waited.await.expect("the queue reaches its length");
    }

    /// Allows for the interrupt a Stop leaves, which a send waits out.
    pub(super) async fn wait_until_sent(&self, count: usize) {
        let sent = async || self.agent_got().len() == count;
        let waited = mainframe_runtime::test_support::poll_until(
            Duration::from_secs(10),
            Duration::from_millis(5),
            sent,
        );
        waited.await.expect("the agent gets every message");
    }

    /// Ids of the user messages that read `text` and are in the transcript.
    pub(super) async fn inserted(&self, text: &str) -> Vec<String> {
        let messages = self.ctx.chat.chat_manager.get_messages(&self.chat).await;
        let hidden = |metadata: &std::collections::HashMap<String, Value>| {
            ["queued", "provisional"]
                .iter()
                .any(|flag| metadata.get(*flag) == Some(&json!(true)))
        };
        messages
            .iter()
            .filter(|m| m.r#type == ChatMessageType::User && !m.metadata.as_ref().is_some_and(hidden))
            .filter(|m| {
                m.content.iter().any(|c| {
                    matches!(c, MessageContent::Leaf(LeafContent::Text { text: t, .. }) if t == text)
                })
            })
            .map(|m| m.id.clone())
            .collect()
    }

    /// What the agent was sent, oldest first.
    pub(super) fn agent_got(&self) -> Vec<String> {
        self.live.sent().into_iter().map(|(_, text)| text).collect()
    }
}

pub(super) fn prompt(id: i64, session: &str, text: &str) -> Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": "session/prompt",
        "params": { "sessionId": session, "prompt": [{ "type": "text", "text": text }] },
    })
}

pub(super) fn keyed(id: i64, session: &str, text: &str, key: &str) -> Value {
    let mut request = prompt(id, session, text);
    request["params"]["idempotencyKey"] = json!(key);
    request
}

/// The result an inserted prompt answers with.
pub(super) fn answered_with(message_id: &str) -> Value {
    mainframe_acp::prompt::prompt_response(message_id)
}

#[tokio::test]
async fn an_idle_prompt_is_answered_with_its_inserted_message() {
    let session = Session::new().await;
    let mut client = session.client();
    session
        .send(&client, prompt(1, &session.chat, "hello"))
        .await;
    let reply = client.reply(1).await;
    let inserted = session.inserted("hello").await;
    assert_eq!(inserted.len(), 1);
    assert_eq!(reply["result"], answered_with(&inserted[0]));
    assert_eq!(session.agent_got(), ["hello"]);
}

#[tokio::test]
async fn a_held_prompt_is_answered_only_once_inserted_however_long_it_waits() {
    let session = Session::new().await;
    let mut client = session.client();
    session.busy().await;
    session
        .send(&client, prompt(2, &session.chat, "next"))
        .await;
    session.wait_until_queued(1).await;
    tokio::time::pause();
    tokio::time::advance(Duration::from_secs(31)).await;
    assert!(client.unanswered(2));
    assert!(session.inserted("next").await.is_empty());
    tokio::time::resume();

    session.finish_turn();
    let reply = client.reply(2).await;
    let inserted = session.inserted("next").await;
    assert_eq!(reply["result"], answered_with(&inserted[0]));
    assert_eq!(session.agent_got(), ["work", "next"]);
}

#[tokio::test]
async fn a_refused_prompt_stores_nothing_and_says_why() {
    let session = Session::new().await;
    let mut client = session.client();
    let mut image = prompt(1, &session.chat, "look");
    let blocks = image["params"]["prompt"].as_array_mut().unwrap();
    blocks.push(json!({ "type": "image", "mimeType": "image/png", "data": "iVBOR" }));
    let mut steer_only = prompt(2, &session.chat, "now");
    steer_only["params"]["_meta"] = json!({ "_mainframe.dev": { "delivery": "steer_only" } });
    session.send(&client, image).await;
    session.send(&client, steer_only).await;
    // Active here, but its chat is gone.
    client.connection.activate("no-such-chat");
    session
        .send(&client, prompt(3, "no-such-chat", "hello"))
        .await;

    assert_eq!(client.reply(1).await["error"]["code"], -32602);
    let refused = client.reply(2).await["error"].clone();
    assert_eq!(
        refused["code"],
        mainframe_types::acp::prompt::PROMPT_REFUSED
    );
    assert_eq!(refused["data"]["_mainframe.dev"]["neverDelivered"], true);
    let missing = client.reply(3).await["error"].clone();
    assert_eq!(
        (
            missing["code"].clone(),
            missing["data"]["sessionId"].clone()
        ),
        (json!(-32002), json!("no-such-chat"))
    );
    assert!(session.agent_got().is_empty());
    assert!(session.inserted("look").await.is_empty() && session.inserted("now").await.is_empty());
}

#[tokio::test]
async fn a_prompt_before_initialize_is_refused_inline() {
    let session = Session::new().await;
    let hub = &session.ctx.chat.facade_hub;
    let (_id, connection, rx) = hub.register("claude".into());
    let client = Client::new(hub, connection, rx);
    let reply = session
        .send(&client, prompt(1, &session.chat, "hello"))
        .await
        .unwrap();
    let reply: Value = serde_json::from_str(&reply).unwrap();
    assert_eq!(
        reply["error"],
        serde_json::to_value(mainframe_acp::initialize_required()).unwrap()
    );
    assert!(session.agent_got().is_empty());
}
