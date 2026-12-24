//! Tag changes reach the chats the daemon has loaded.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use mainframe_types::events::DaemonEvent;
use reqwest::StatusCode;
use serde_json::json;
use support::{TestServer, spawn_test_server};

fn client() -> reqwest::Client {
    reqwest::Client::new()
}

/// Seeds a chat the daemon has loaded; returns its id.
async fn seed_loaded_chat(server: &TestServer) -> String {
    let chat_id = server
        .ctx
        .core
        .db
        .call(|db| {
            let project = db.projects.create("/tmp/tags-proj", Some("p"))?;
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".to_string(),
                ..Default::default()
            })?;
            Ok(chat.id)
        })
        .await
        .unwrap();
    let manager = &server.ctx.chat.chat_manager;
    manager.load_chat(&chat_id).await;
    assert!(manager.is_chat_loaded(&chat_id));
    chat_id
}

async fn put_tags(server: &TestServer, chat_id: &str, tags: &[&str]) {
    let resp = client()
        .put(server.http_url(&format!("/api/chats/{chat_id}/tags")))
        .json(&json!({ "tags": tags }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
}

fn live_tags(server: &TestServer, chat_id: &str) -> Vec<String> {
    let chat = server.ctx.chat.chat_manager.get_chat(chat_id).unwrap();
    chat.tags.unwrap_or_default()
}

#[tokio::test]
async fn tags_of_a_loaded_chat_are_in_its_next_update() {
    let server = spawn_test_server(None).await;
    let chat_id = seed_loaded_chat(&server).await;
    let mut events = server.ctx.core.broadcast.subscribe();

    put_tags(&server, &chat_id, &["bug"]).await;

    assert_eq!(live_tags(&server, &chat_id), ["bug"]);
    let DaemonEvent::ChatUpdated { chat, .. } = events.try_recv().unwrap() else {
        panic!("expected a chat update");
    };
    assert_eq!(chat.tags, Some(vec!["bug".to_string()]));
}

#[tokio::test]
async fn renaming_and_deleting_a_tag_reach_the_loaded_chats() {
    let server = spawn_test_server(None).await;
    let chat_id = seed_loaded_chat(&server).await;
    put_tags(&server, &chat_id, &["bug", "ui"]).await;

    client()
        .patch(server.http_url("/api/tags/bug"))
        .json(&json!({ "rename": "defect" }))
        .send()
        .await
        .unwrap();
    assert_eq!(live_tags(&server, &chat_id), ["defect", "ui"]);

    client()
        .delete(server.http_url("/api/tags/ui"))
        .send()
        .await
        .unwrap();
    assert_eq!(live_tags(&server, &chat_id), ["defect"]);
}
