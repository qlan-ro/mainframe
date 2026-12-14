//! A prompt's resource links reach every reader as `resource_link` blocks in
//! prompt order, live and on replay, under the message id the prompt is
//! answered with. Nothing a link names is read.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use support::WsClient;
use support::facade::{FacadeServer, activate, connect, spawn_facade_server};
use support::tool_timing_adapter::ToolTimingAdapter;

/// Every frame up to and including the reply to request `id`, then any
/// update `more` still waits for.
async fn frames_until(ws: &mut WsClient, id: i64, more: impl Fn(&[Value]) -> bool) -> Vec<Value> {
    let read = async {
        let mut frames: Vec<Value> = Vec::new();
        while !frames.iter().any(|f| f["id"] == json!(id)) || !more(&frames) {
            frames.push(ws.read_event().await);
        }
        frames
    };
    tokio::time::timeout(Duration::from_secs(10), read)
        .await
        .expect("the frames arrive")
}

fn user_messages<'a>(frames: &'a [Value], message_id: &Value) -> Vec<&'a Value> {
    frames
        .iter()
        .map(|frame| &frame["params"]["update"])
        .filter(|update| update["sessionUpdate"] == "user_message")
        .filter(|update| &update["messageId"] == message_id)
        .collect()
}

fn answer(frames: &[Value], id: i64) -> Value {
    let reply = frames.iter().find(|f| f["id"] == json!(id)).unwrap();
    reply["result"]["messageId"].clone()
}

async fn replay(facade: &FacadeServer) -> Vec<Value> {
    let (mut ws, _) = connect(facade, json!({})).await;
    let resume = json!({
        "jsonrpc": "2.0", "id": 1, "method": "session/resume",
        "params": { "sessionId": facade.chat_id, "cwd": facade.cwd(), "replayFrom": { "type": "start" } },
    });
    ws.send_json(&resume).await;
    frames_until(&mut ws, 1, |_| true).await
}

#[tokio::test]
async fn links_reach_live_and_replaying_readers_in_prompt_order() {
    let facade = spawn_facade_server(Arc::new(ToolTimingAdapter::default())).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    activate(&mut ws, &facade, &facade.chat_id, 1).await;
    let outside = tempfile::tempdir().unwrap();
    let notes = outside.path().join("notes.md");
    std::fs::write(&notes, "SECRET-NOTES-BODY").unwrap();
    let blocks = json!([
        { "type": "text", "text": "Compare" },
        {
            "type": "resource_link", "uri": format!("file://{}", notes.display()),
            "name": "notes.md", "title": "Notes", "description": "Review notes",
            "mimeType": "text/markdown", "size": 17,
        },
        { "type": "text", "text": "with" },
        { "type": "resource_link", "uri": "https://example.com/spec", "name": "spec" },
    ]);
    ws.send_json(&json!({
        "jsonrpc": "2.0", "id": 2, "method": "session/prompt",
        "params": { "sessionId": facade.chat_id, "prompt": blocks },
    }))
    .await;
    let live = frames_until(&mut ws, 2, |frames| {
        frames
            .iter()
            .any(|f| f["params"]["update"]["sessionUpdate"] == "user_message")
    })
    .await;
    let message_id = answer(&live, 2);

    let shown = user_messages(&live, &message_id);
    assert!(!shown.is_empty(), "{live:#?}");
    assert!(
        shown.iter().all(|update| update["content"] == blocks),
        "{shown:#?}"
    );
    let replayed = replay(&facade).await;
    let shown = user_messages(&replayed, &message_id);
    assert_eq!(shown.len(), 1, "one copy on replay: {replayed:#?}");
    assert_eq!(shown[0]["content"], blocks);
    let everything = json!([live, replayed]).to_string();
    assert!(!everything.contains("SECRET-NOTES-BODY"));
}
