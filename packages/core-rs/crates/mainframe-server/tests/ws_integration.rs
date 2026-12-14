//! WebSocket integration tests — auth, file subscriptions, and broadcast
//! gating, plus the connect/ready/subscribe/ack/file:changed flow. Real app,
//! real FileWatcherService, real in-memory DB (no mocks).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::time::Duration;

use mainframe_server::websocket::is_ws_auth_required;
use serde_json::json;
use support::{WsClient, spawn_test_server};

const SECRET: &str = "test-secret";

// ── isWsAuthRequired ─────────────────────────────────────────────────────────

#[test]
fn is_ws_auth_required_matches_ts() {
    assert!(is_ws_auth_required("192.168.1.100", Some(SECRET)));
    assert!(!is_ws_auth_required("127.0.0.1", Some(SECRET)));
    assert!(!is_ws_auth_required("::1", Some(SECRET)));
    assert!(!is_ws_auth_required("::ffff:127.0.0.1", Some(SECRET)));
    assert!(!is_ws_auth_required("192.168.1.100", None));
}

// ── connection lifecycle ─────────────────────────────────────────────────────

#[tokio::test]
async fn connect_receives_connection_ready() {
    let server = spawn_test_server(None).await;
    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    let ready = ws.read_event().await;
    assert_eq!(ready["type"], "connection.ready");
    assert!(ready["clientId"].as_str().is_some_and(|id| !id.is_empty()));
}

#[tokio::test]
async fn subscribe_emits_the_offer_snapshot_then_ack() {
    let server = spawn_test_server(None).await;
    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    ws.wait_for("connection.ready").await;

    ws.send_json(&json!({ "type": "subscribe", "chatId": "c1" }))
        .await;

    // Frame order on subscribe: worktree.offer.snapshot (offers [] with no
    // pending offers — this is the UI's only re-seed path, so it must fire
    // even when empty), then subscribe:ack. Queued prompts ride the facade's
    // _mainframe.dev/queue_state, not this socket.
    let offer_snapshot = ws.read_event().await;
    assert_eq!(offer_snapshot["type"], "worktree.offer.snapshot");
    assert_eq!(offer_snapshot["chatId"], "c1");
    assert_eq!(offer_snapshot["offers"], json!([]));

    let ack = ws.read_event().await;
    assert_eq!(ack["type"], "subscribe:ack");
    assert_eq!(ack["chatId"], "c1");
}

#[tokio::test]
async fn offer_snapshot_only_receives_offers_without_subscribing_to_chat_events() {
    use mainframe_types::{events::DaemonEvent, worktree_offer::WorktreeOfferOutcome};

    let server = spawn_test_server(None).await;
    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    ws.wait_for("connection.ready").await;
    let chat_id = "idle-chat";
    ws.send_json(&json!({
        "type": "subscribe",
        "chatId": chat_id,
        "offerSnapshotOnly": true,
    }))
    .await;
    assert_eq!(
        ws.wait_for("worktree.offer.snapshot").await["offers"],
        json!([])
    );
    let ack = ws.wait_for("subscribe:ack").await;
    assert_eq!(ack["chatId"], chat_id);
    let _ = server.ctx.core.broadcast.send(DaemonEvent::ContextUpdated {
        chat_id: chat_id.into(),
        file_paths: None,
    });
    let _ = server
        .ctx
        .core
        .broadcast
        .send(DaemonEvent::WorktreeOfferResolved {
            chat_id: chat_id.into(),
            worktree_path: "/project/worktree".into(),
            outcome: WorktreeOfferOutcome::Dismissed,
        });
    assert_eq!(ws.read_event().await["type"], "worktree.offer.resolved");
}

// ── file subscriptions ───────────────────────────────────────────────────────

#[tokio::test]
async fn file_subscribe_absolute_acks_and_receives_file_changed() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("hello.ts");
    std::fs::write(&file, "// hello").unwrap();
    let abs = file.to_string_lossy().into_owned();

    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    ws.wait_for("connection.ready").await;

    ws.send_json(&json!({ "type": "subscribe:file", "path": abs }))
        .await;
    let ack = ws.wait_for("subscribe:file:ack").await;
    assert_eq!(ack["requestedPath"], abs);
    assert!(
        ack["resolvedPath"]
            .as_str()
            .is_some_and(|p| p.ends_with("hello.ts"))
    );

    let changed = tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            std::fs::write(&file, "// changed").unwrap();
            if let Ok(event) =
                tokio::time::timeout(Duration::from_secs(1), ws.wait_for("file:changed")).await
            {
                break event;
            }
        }
    })
    .await
    .expect("file watcher observed a write");
    assert!(
        changed["path"]
            .as_str()
            .is_some_and(|p| p.ends_with("hello.ts"))
    );
}

#[tokio::test]
async fn file_subscribe_relative_resolves_against_project() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("hello.ts"), "// hello").unwrap();
    let project_id = server.create_project(&dir.path().to_string_lossy()).await;

    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    ws.wait_for("connection.ready").await;

    ws.send_json(&json!({
        "type": "subscribe:file",
        "path": "hello.ts",
        "projectId": project_id,
    }))
    .await;
    let ack = ws.wait_for("subscribe:file:ack").await;
    assert_eq!(ack["requestedPath"], "hello.ts");
    assert!(
        ack["resolvedPath"]
            .as_str()
            .is_some_and(|p| p.ends_with("hello.ts"))
    );
}

#[tokio::test]
async fn file_subscribe_relative_without_project_is_rejected() {
    let server = spawn_test_server(None).await;
    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    ws.wait_for("connection.ready").await;
    ws.send_json(&json!({ "type": "subscribe:file", "path": "hello.ts" }))
        .await;
    // No projectId → no resolution context → no ack.
    ws.assert_absent("subscribe:file:ack", Duration::from_millis(400))
        .await;
}

#[tokio::test]
async fn file_subscribe_rejects_chat_project_ownership_mismatch() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("hello.ts"), "// hello").unwrap();
    let proj_a = server.create_project(&dir.path().to_string_lossy()).await;
    let proj_b = server
        .create_project(&dir.path().join("b").to_string_lossy())
        .await;
    // A chat that belongs to proj_a.
    let proj_a_for_chat = proj_a.clone();
    let chat_id = server
        .ctx
        .core
        .db
        .call(move |db| {
            db.chats.create(&mainframe_types::chat::NewChat {
                project_id: proj_a_for_chat,
                adapter_id: "claude".to_string(),
                ..Default::default()
            })
        })
        .await
        .unwrap()
        .id;

    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    ws.wait_for("connection.ready").await;

    // Claiming proj_b for a chat owned by proj_a must be rejected.
    ws.send_json(&json!({
        "type": "subscribe:file",
        "path": "hello.ts",
        "projectId": proj_b,
        "chatId": chat_id,
    }))
    .await;
    ws.assert_absent("subscribe:file:ack", Duration::from_millis(400))
        .await;
}

// ── upgrade auth ─────────────────────────────────────────────────────────────

#[tokio::test]
async fn upgrade_rejects_invalid_token_from_non_localhost() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    match WsClient::connect(server.addr, "/?token=garbage", Some("2.2.2.2")).await {
        Err(code) => assert_eq!(code, 401),
        Ok(_) => panic!("upgrade should have been rejected with 401"),
    }
}

#[tokio::test]
async fn upgrade_accepts_valid_token_from_non_localhost() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = server.register_device_token(SECRET, "mobile-1").await;
    let mut ws = WsClient::connect(server.addr, &format!("/?token={token}"), Some("2.2.2.2"))
        .await
        .unwrap();
    assert_eq!(ws.read_event().await["type"], "connection.ready");
}

#[tokio::test]
async fn upgrade_allows_localhost_without_token() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    // Loopback peer (no X-Forwarded-For), secret set → still allowed.
    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    assert_eq!(ws.read_event().await["type"], "connection.ready");
}

// ── broadcast gating ─────────────────────────────────────────────────────────

#[tokio::test]
async fn connection_global_event_reaches_unsubscribed_client() {
    let server = spawn_test_server(None).await;
    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    ws.wait_for("connection.ready").await;

    // chat.notification is connection-global — delivered even without a subscription.
    let _ =
        server
            .ctx
            .core
            .broadcast
            .send(mainframe_types::events::DaemonEvent::ChatNotification {
                chat_id: "background-chat".into(),
                title: "Task Complete".into(),
                body: "done".into(),
                level: mainframe_types::events::ChatNotificationLevel::Success,
                kind: Some(mainframe_types::events::ChatNotificationKind::TaskComplete),
            });
    let event = ws.wait_for("chat.notification").await;
    assert_eq!(event["chatId"], "background-chat");
}

#[tokio::test]
async fn chat_scoped_event_withheld_from_unsubscribed_client() {
    let server = spawn_test_server(None).await;
    let mut ws = WsClient::connect(server.addr, "/", None).await.unwrap();
    ws.wait_for("connection.ready").await;

    // context.updated carries a chatId and is NOT connection-global → withheld
    // from a client that never subscribed to that chat.
    let _ = server
        .ctx
        .core
        .broadcast
        .send(mainframe_types::events::DaemonEvent::ContextUpdated {
            chat_id: "background-chat".into(),
            file_paths: None,
        });
    ws.assert_absent("context.updated", Duration::from_millis(400))
        .await;
}
