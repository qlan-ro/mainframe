use std::sync::Arc;

use serde_json::{Value, json};

use crate::chat_test_support::{LiveStub, StubAdapter};
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_chat, create_project, new_chat};

struct Worker {
    client: RouteClient,
    live: Arc<LiveStub>,
    chat: String,
}

impl Worker {
    async fn start() -> Self {
        let adapter = StubAdapter::live("claude");
        let live = adapter.live.clone().unwrap();
        let ctx = AppCtx::test_ctx();
        ctx.core.adapter_registry.register(adapter);
        let client = RouteClient::start(ctx).await;
        let project = create_project(&client.ctx, "default").await;
        let chat = create_chat(&client.ctx, new_chat(&project.id)).await.id;
        Self { client, live, chat }
    }

    async fn turn(&self, subtype: &str) {
        let chats = &self.client.ctx.chat.chat_manager;
        let sent = chats.send_message(&self.chat, "Trim the bundle", None, None);
        sent.await.unwrap();
        let result = json!({ "subtype": subtype });
        let sink = self.live.sink(&self.chat);
        sink.on_result(serde_json::from_value(result).unwrap());
    }

    /// The mark a device sees when it lists the chat.
    async fn unread(&self) -> Value {
        let listed = self.client.data("GET /api/chats", "").await;
        let rows = listed.as_array().unwrap();
        rows.iter().find(|row| row["id"] == self.chat).unwrap()["unreadAt"].clone()
    }

    async fn read(&self, unread_at: &Value) {
        let route = format!("POST /api/chats/{}/read", self.chat);
        self.client
            .data(&route, json!({ "unreadAt": unread_at }))
            .await;
    }
}

#[tokio::test]
async fn an_answer_read_on_one_device_is_read_on_every_device() {
    let worker = Worker::start().await;
    assert_eq!(worker.unread().await, Value::Null);
    worker.turn("success").await;
    let ended = worker.unread().await;
    assert!(ended.is_string());

    // Read as it was before the last answer: that one is still new.
    worker.read(&json!("2020-01-01T00:00:00.000Z")).await;
    assert_eq!(worker.unread().await, ended);

    worker.read(&ended).await;
    assert_eq!(worker.unread().await, Value::Null);
    assert_eq!(
        worker
            .client
            .send("POST /api/chats/gone/read", json!({ "unreadAt": ended }))
            .await
            .0,
        404
    );
}

#[tokio::test]
async fn a_run_the_person_stopped_is_nothing_new() {
    let worker = Worker::start().await;
    worker.turn("interrupted").await;
    assert_eq!(worker.unread().await, Value::Null);
}
