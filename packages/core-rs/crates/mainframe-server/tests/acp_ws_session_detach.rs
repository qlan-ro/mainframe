//! `_mainframe.dev/session_detach`.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;
use std::time::Duration;

use mainframe_adapter_mock::MockCliAdapter;
use mainframe_chat::chat_surface::ChatSurface;
use serde_json::json;
use support::facade::{activate, connect, read_until, revision_event, spawn_facade_server};

/// A detached session stops receiving updates and is no longer active, so a
/// prompt for it is refused rather than attaching it again.
#[tokio::test]
async fn session_detach_stops_updates_and_deactivates_the_session() {
    let facade = spawn_facade_server(Arc::new(MockCliAdapter::default())).await;
    let chat = facade.chat_id.clone();
    let hub = Arc::clone(&facade.server.ctx.chat.facade_hub);
    let (mut ws, _) = connect(&facade, json!({})).await;
    activate(&mut ws, &facade, &chat, 1).await;

    hub.on_chat_surface_event(revision_event(&chat, "hello"));
    let frame = ws.read_event().await;
    assert_eq!(frame["method"], json!("session/update"));

    ws.send_json(&json!({
        "jsonrpc": "2.0",
        "method": "_mainframe.dev/session_detach",
        "params": { "sessionId": chat }
    }))
    .await;
    ws.send_json(&json!({
        "jsonrpc": "2.0", "id": 2, "method": "session/prompt",
        "params": { "sessionId": chat, "prompt": [{ "type": "text", "text": "hi" }] }
    }))
    .await;
    let refused = read_until(&mut ws, |frame| frame["id"] == json!(2)).await;
    assert_eq!(refused["error"]["code"], json!(-32002));

    hub.on_chat_surface_event(revision_event(&chat, "hello world"));
    let silent = tokio::time::timeout(Duration::from_millis(200), ws.read_event()).await;
    assert!(silent.is_err(), "a detached session sent {silent:?}");
}
