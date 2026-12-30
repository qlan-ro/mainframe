//! The user's Stop over REST: one the agent refuses fails and leaves the turn
//! running, and a retry stops it.

use std::sync::atomic::Ordering;

use reqwest::StatusCode;
use serde_json::json;

use crate::chat_test_support::StubAdapter;
use crate::ctx::AppCtx;
use crate::routes::route_test_support::{RouteClient, create_chat, create_project, new_chat};

#[tokio::test]
async fn a_stop_the_agent_refuses_fails_and_a_retry_stops_the_turn() {
    let client = RouteClient::start(AppCtx::test_ctx()).await;
    let adapter = StubAdapter::live("claude");
    let live = adapter.live.clone().unwrap();
    client.ctx.core.adapter_registry.register(adapter);
    let project = create_project(&client.ctx, "refused-stop").await;
    let chat = create_chat(&client.ctx, new_chat(&project.id)).await.id;
    let manager = &client.ctx.chat.chat_manager;
    manager
        .send_message(&chat, "work", None, None)
        .await
        .unwrap();
    live.refuse_interrupt.store(true, Ordering::SeqCst);

    let stop = format!("POST /api/chats/{chat}/interrupt");
    let refused = json!({ "success": false, "error": "Could not stop the session." });
    assert_eq!(
        client.send(&stop, "").await,
        (StatusCode::INTERNAL_SERVER_ERROR, refused)
    );
    assert!(manager.is_chat_working(&chat));

    live.refuse_interrupt.store(false, Ordering::SeqCst);
    assert_eq!(client.send(&stop, "").await.0, StatusCode::OK);
}
