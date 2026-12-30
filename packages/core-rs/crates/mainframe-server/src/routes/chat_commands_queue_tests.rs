//! Taking a queued message back over REST, and asking where one stands.

use std::sync::Arc;
use std::time::Duration;

use mainframe_chat::chat_manager::{PromptAdmission, PromptRoute, PromptSubmission};
use mainframe_runtime::test_support::poll_until;
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent};
use mainframe_types::content::LeafContent;
use serde_json::{Value, json};

use crate::chat_test_support::{LiveStub, StubAdapter, StubHistory};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_chat, create_project, new_chat};

struct Queue {
    client: RouteClient,
    live: Arc<LiveStub>,
    chat: String,
}

impl Queue {
    /// A chat whose agent is busy with "work".
    async fn busy() -> Self {
        let client = RouteClient::start(AppCtx::test_ctx()).await;
        let adapter = StubAdapter::live("claude");
        let live = adapter.live.clone().unwrap();
        client.ctx.core.adapter_registry.register(adapter);
        let project = create_project(&client.ctx, "queue").await;
        let chat = create_chat(&client.ctx, new_chat(&project.id)).await.id;
        let manager = &client.ctx.chat.chat_manager;
        let sent = manager.send_message(&chat, "work", None, None);
        sent.await.unwrap();
        Self { client, live, chat }
    }

    async fn hold(&self, id: &str, text: &str, attachment_ids: Option<Vec<String>>) {
        let content = vec![LeafContent::Text {
            text: text.into(),
            parent_tool_use_id: None,
        }];
        let submission = PromptSubmission {
            text: text.into(),
            content,
            attachment_ids,
            invocation: None,
            route: PromptRoute::Hold,
            message_id: Some(id.into()),
            turn_context: None,
            read_only: false,
        };
        let manager = &self.client.ctx.chat.chat_manager;
        let held = manager.submit_prompt(&self.chat, submission).await.unwrap();
        assert!(matches!(held, PromptAdmission::Held(..)));
    }

    async fn upload(&self) -> String {
        let route = format!("POST /api/chats/{}/attachments", self.chat);
        let file = json!({ "name": "plan.txt", "mediaType": "text/plain", "data": "cGxhbg==" });
        let saved = self.client.data(&route, json!({ "attachments": [file] }));
        saved.await["attachments"][0]["id"]
            .as_str()
            .unwrap()
            .to_owned()
    }

    fn row(&self, method: &str, id: &str) -> String {
        format!("{method} /api/chats/{}/queue/{id}", self.chat)
    }

    async fn take_back(&self, id: &str) -> Value {
        self.client.data(&self.row("DELETE", id), "").await
    }

    async fn status(&self, id: &str) -> Value {
        self.client.data(&self.row("GET", id), "").await
    }

    async fn state(&self, id: &str) -> Value {
        self.status(id).await["state"].take()
    }

    fn agent_got(&self, text: &str) -> usize {
        let sent = self.live.sent();
        sent.iter().filter(|(_, got)| got == text).count()
    }

    async fn wait_until_sent(&self, text: &str) {
        let sent = async || self.agent_got(text) == 1;
        poll_until(Duration::from_secs(10), Duration::from_millis(5), sent)
            .await
            .expect("the agent gets the message");
    }

    /// The daemon started again on the same files, over `history`, the
    /// agent's own transcript.
    async fn restarted(self, history: Vec<ChatMessage>) -> Self {
        let core = &self.client.ctx.core;
        let ctx = AppCtx::test_builder(core.db.clone(), core.data_dir.clone());
        let ctx = Arc::new(ctx.build().unwrap());
        let history = Arc::new(StubHistory::new(vec![history]));
        let adapter = StubAdapter::with_history("claude", history);
        ctx.core.adapter_registry.register(adapter);
        Self {
            client: RouteClient::start(ctx).await,
            ..self
        }
    }
}

fn user_message(id: &str, chat: &str) -> ChatMessage {
    ChatMessage {
        id: id.into(),
        chat_id: chat.into(),
        r#type: ChatMessageType::User,
        content: vec![MessageContent::Leaf(LeafContent::Text {
            text: "next".into(),
            parent_tool_use_id: None,
        })],
        timestamp: "2026-01-01T00:00:00.000Z".into(),
        metadata: None,
    }
}

/// Another device's edit is in the reply, and so are the files, which stay
/// downloadable once the row is gone.
#[tokio::test]
async fn a_message_taken_back_is_whole_whether_queued_parked_or_restored() {
    for case in ["queued", "parked", "restored"] {
        let mut queue = Queue::busy().await;
        let file = queue.upload().await;
        queue
            .hold("m1", "first text", Some(vec![file.clone()]))
            .await;
        let queued = queue.status("m1").await["message"].take();
        let edit = queue.row("PATCH", "m1");
        let edited = json!({ "content": "edited elsewhere" });
        queue.client.data(&edit, &edited).await;
        if case != "queued" {
            let manager = &queue.client.ctx.chat.chat_manager;
            manager.park_prompt(&queue.chat, "m1").await.unwrap();
        }
        if case == "restored" {
            queue = queue.restarted(Vec::new()).await;
        }

        let reply = queue.take_back("m1").await;

        let message = &reply["message"];
        assert_eq!(reply["cancelled"], true, "{case}");
        assert_eq!(message["content"], "edited elsewhere", "{case}");
        assert_eq!(message["attachmentIds"], json!([file]), "{case}");
        assert_eq!(message["messageId"], "m1", "{case}");
        assert_eq!(message["timestamp"], queued["timestamp"], "{case}");
        let download = format!("GET /api/chats/{}/attachments/{file}", queue.chat);
        let kept = queue.client.data(&download, "").await;
        assert_eq!(kept["data"], "cGxhbg==", "{case}");
        let again = json!({ "cancelled": false, "reason": "not_found" });
        assert_eq!(queue.take_back("m1").await, again, "{case}");
        assert_eq!(queue.state("m1").await, "not_found", "{case}");
    }
}

/// The turn ends as the message is taken back: it is either the sender's
/// again or in the conversation, never both and never neither.
#[tokio::test(flavor = "multi_thread")]
async fn a_message_taken_back_as_it_goes_out_ends_up_in_one_place() {
    for round in 0..20 {
        let queue = Queue::busy().await;
        queue.hold("m1", "next", None).await;
        let turn_ends = async {
            for _ in 0..round * 10 {
                tokio::task::yield_now().await;
            }
            queue.live.end_turn(&queue.chat, "success");
        };
        let (reply, ()) = tokio::join!(queue.take_back("m1"), turn_ends);
        if reply["cancelled"] == true {
            assert_eq!(reply["message"]["content"], "next", "round {round}");
            assert_eq!(queue.state("m1").await, "not_found", "round {round}");
            assert_eq!(queue.agent_got("next"), 0, "round {round}");
        } else {
            queue.wait_until_sent("next").await;
            assert_ne!(queue.state("m1").await, "not_found", "round {round}");
        }
    }
}

/// An edit another device was told is saved is in what comes back.
#[tokio::test(flavor = "multi_thread")]
async fn an_edit_that_races_the_take_back_is_returned_or_refused() {
    for round in 0..20 {
        let queue = Queue::busy().await;
        queue.hold("m1", "next", None).await;
        let edit = queue.row("PATCH", "m1");
        let body = json!({ "content": "edited" });
        let edited = queue.client.send(&edit, &body);
        let (reply, (status, _)) = tokio::join!(queue.take_back("m1"), edited);
        let expected = if status.is_success() {
            "edited"
        } else {
            "next"
        };
        assert_eq!(reply["message"]["content"], expected, "round {round}");
    }
}

#[tokio::test]
async fn a_message_s_place_is_known_before_and_after_a_restart() {
    let queue = Queue::busy().await;
    queue.hold("m1", "next", None).await;
    queue.hold("m2", "waiting", None).await;
    assert_eq!(queue.state("m1").await, "queued");
    assert_eq!(queue.state("never-sent").await, "not_found");

    queue.live.end_turn(&queue.chat, "success");
    queue.wait_until_sent("next").await;
    let delivered = async || queue.state("m1").await == "delivered";
    poll_until(Duration::from_secs(5), Duration::from_millis(5), delivered)
        .await
        .expect("the sent message is delivered");

    let transcript = vec![user_message("m1", &queue.chat)];
    let queue = queue.restarted(transcript).await;
    assert_eq!(queue.state("m1").await, "delivered");
    let waiting = queue.status("m2").await;
    assert_eq!(waiting["state"], "queued");
    assert_eq!(waiting["message"]["content"], "waiting");
    assert_eq!(queue.state("never-sent").await, "not_found");
}

/// A transcript that cannot be read proves nothing.
#[tokio::test]
async fn a_message_s_place_is_an_error_when_the_transcript_cannot_be_read() {
    let queue = Queue::busy().await.restarted(Vec::new()).await;
    let history = StubHistory::new(Vec::new());
    history
        .fail
        .store(true, std::sync::atomic::Ordering::SeqCst);
    let adapter = StubAdapter::with_history("claude", Arc::new(history));
    queue.client.ctx.core.adapter_registry.register(adapter);
    let (status, reply) = queue.client.send(&queue.row("GET", "m1"), "").await;
    let refused = json!({
        "success": false, "error": "Could not check whether the message was sent."
    });
    assert_eq!((status.as_u16(), reply), (500, refused));
}
