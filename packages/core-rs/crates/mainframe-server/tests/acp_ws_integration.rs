//! `/acp/{adapter-profile}` integration tests: auth parity with `/`, profile
//! validation, the `initialize` handshake's both branches (supported version
//! succeeds, unsupported gets a structured error with the connection still
//! open), the heartbeat cadence, and the daemon side of the facade connection
//! registry.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::time::Duration;

use mainframe_adapter_mock::MockCliAdapter;
use serde_json::json;
use support::{TestServer, TestServerOptions, WsClient, spawn_test_server, spawn_test_server_with};

async fn server_with_mock_adapter() -> TestServer {
    let server = spawn_test_server(None).await;
    server
        .ctx
        .core
        .adapter_registry
        .register(std::sync::Arc::new(MockCliAdapter::default()));
    server
}

fn initialize_request(id: i64, protocol_version: i64) -> serde_json::Value {
    json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": "initialize",
        "params": {
            "protocolVersion": protocol_version,
            "info": { "name": "mainframe-ui", "version": "2.2.0" }
        }
    })
}

/// Connect and negotiate, draining the `initialize` reply — every method but
/// `initialize` itself is refused before this.
async fn connect_initialized(server: &TestServer, path: &str) -> WsClient {
    let mut ws = WsClient::connect(server.addr, path, None).await.unwrap();
    ws.send_json(&initialize_request(0, 2)).await;
    let reply = ws.read_event().await;
    assert!(
        reply.get("result").is_some(),
        "initialize must succeed: {reply}"
    );
    ws
}

// ── profile validation ──────────────────────────────────────────────────────

#[tokio::test]
async fn unknown_adapter_profile_is_rejected_with_404() {
    let server = spawn_test_server(None).await;
    match WsClient::connect(server.addr, "/acp/no-such-adapter", None).await {
        Err(code) => assert_eq!(code, 404),
        Ok(_) => panic!("upgrade to an unregistered profile should have been rejected"),
    }
}

// ── upgrade auth (parity with `/`) ──────────────────────────────────────────

#[tokio::test]
async fn upgrade_rejects_invalid_token_from_non_localhost() {
    let server = spawn_test_server(Some("test-secret".to_string())).await;
    server
        .ctx
        .core
        .adapter_registry
        .register(std::sync::Arc::new(MockCliAdapter::default()));
    match WsClient::connect(server.addr, "/acp/mock-cli?token=garbage", Some("2.2.2.2")).await {
        Err(code) => assert_eq!(code, 401),
        Ok(_) => panic!("upgrade should have been rejected with 401"),
    }
}

// ── initialize handshake ─────────────────────────────────────────────────────

#[tokio::test]
async fn initialize_at_the_pinned_version_returns_a_result_with_capabilities() {
    let server = server_with_mock_adapter().await;
    let mut ws = WsClient::connect(server.addr, "/acp/mock-cli", None)
        .await
        .unwrap();

    ws.send_json(&initialize_request(1, 2)).await;
    let reply = ws.read_event().await;

    assert_eq!(reply["id"], json!(1));
    assert_eq!(reply["result"]["protocolVersion"], json!(2));
    assert_eq!(reply["result"]["info"]["name"], json!("mainframe-daemon"));
    let capabilities = &reply["result"]["capabilities"];
    assert!(capabilities["session"].is_object(), "{reply}");
    assert_eq!(
        capabilities["_meta"]["_mainframe.dev"]["heartbeatIntervalMs"],
        json!(mainframe_acp::DEFAULT_HEARTBEAT_INTERVAL_MS)
    );
    assert!(reply["result"].get("_meta").is_none(), "{reply}");
}

#[tokio::test]
async fn unsupported_version_gets_a_structured_error_and_the_connection_stays_open() {
    let server = server_with_mock_adapter().await;
    let mut ws = WsClient::connect(server.addr, "/acp/mock-cli", None)
        .await
        .unwrap();

    ws.send_json(&initialize_request(1, 1)).await;
    let error_reply = ws.read_event().await;
    assert_eq!(error_reply["error"]["code"], json!(-32022));
    assert_eq!(
        error_reply["error"]["data"],
        json!({ "requested": 1, "supported": [2] })
    );

    // The socket is still open, and a newer requested version settles on 2.
    ws.send_json(&initialize_request(2, 99)).await;
    let ok_reply = ws.read_event().await;
    assert_eq!(ok_reply["result"]["protocolVersion"], json!(2));
}

#[tokio::test]
async fn unknown_method_gets_method_not_found() {
    let server = server_with_mock_adapter().await;
    let mut ws = connect_initialized(&server, "/acp/mock-cli").await;

    ws.send_json(&json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "definitely/not-a-method",
        "params": {}
    }))
    .await;
    let reply = ws.read_event().await;
    assert_eq!(reply["error"]["code"], json!(-32601));
}

// ── initialize is mandatory ──────────────────────────────────────────────────

#[tokio::test]
async fn a_session_method_before_initialize_is_refused() {
    let server = server_with_mock_adapter().await;
    let mut ws = WsClient::connect(server.addr, "/acp/mock-cli", None)
        .await
        .unwrap();

    ws.send_json(&json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "session/prompt",
        "params": { "sessionId": "chat-1", "prompt": [{ "type": "text", "text": "hi" }] }
    }))
    .await;
    let reply = ws.read_event().await;
    assert_eq!(reply["id"], json!(1));
    assert_eq!(reply["error"]["code"], json!(-32600));
    assert_eq!(reply["error"]["message"], json!("initialize required"));

    // The socket stays open: `initialize` on the same connection still works.
    ws.send_json(&initialize_request(2, 2)).await;
    let ok_reply = ws.read_event().await;
    assert!(ok_reply.get("result").is_some());
}

/// A resume of a session the daemon does not hold is `-32002` naming it,
/// with no replay and no `replay_complete`.
#[tokio::test]
async fn resuming_an_unknown_session_is_not_found() {
    let server = server_with_mock_adapter().await;
    let mut ws = connect_initialized(&server, "/acp/mock-cli").await;

    ws.send_json(&json!({
        "jsonrpc": "2.0",
        "id": 7,
        "method": "session/resume",
        "params": { "sessionId": "no-such-chat", "cwd": "/tmp", "replayFrom": { "type": "start" } }
    }))
    .await;
    let reply = ws.read_event().await;
    assert_eq!(reply["id"], json!(7));
    assert_eq!(reply["error"]["code"], json!(-32002), "{reply}");
    assert_eq!(reply["error"]["data"]["sessionId"], json!("no-such-chat"));
}

#[tokio::test]
async fn malformed_frame_gets_a_parse_error_and_the_connection_stays_open() {
    let server = server_with_mock_adapter().await;
    let mut ws = WsClient::connect(server.addr, "/acp/mock-cli", None)
        .await
        .unwrap();

    ws.send_text("{not json").await;
    let reply = ws.read_event().await;
    assert_eq!(reply["error"]["code"], json!(-32700));

    ws.send_json(&initialize_request(1, 2)).await;
    let ok_reply = ws.read_event().await;
    assert!(ok_reply.get("result").is_some());
}

// ── heartbeat ────────────────────────────────────────────────────────────────

/// Heartbeats are a negotiated extension: they start once an `initialize`
/// opts in, and a plain ACP peer never receives one.
#[tokio::test]
async fn heartbeat_arrives_periodically_at_the_configured_cadence() {
    let server = spawn_test_server_with(TestServerOptions {
        facade_heartbeat_interval_ms: 50,
        ..TestServerOptions::default()
    })
    .await;
    server
        .ctx
        .core
        .adapter_registry
        .register(std::sync::Arc::new(MockCliAdapter::default()));
    let mut ws = WsClient::connect(server.addr, "/acp/mock-cli", None)
        .await
        .unwrap();
    let mut initialize = initialize_request(0, 2);
    initialize["params"]["capabilities"] =
        json!({ "_meta": { "_mainframe.dev": { "heartbeat": true } } });
    ws.send_json(&initialize).await;
    assert!(ws.read_event().await.get("result").is_some());

    let first = tokio::time::timeout(Duration::from_secs(2), ws.read_event())
        .await
        .expect("first heartbeat must arrive within the timeout");
    assert_eq!(first["method"], json!("_mainframe.dev/heartbeat"));
    assert_eq!(first["params"]["sequence"], json!(1));

    let second = tokio::time::timeout(Duration::from_secs(2), ws.read_event())
        .await
        .expect("second heartbeat must arrive within the timeout");
    assert_eq!(second["params"]["sequence"], json!(2));
}

// ── connection registry ──────────────────────────────────────────────────────

include!("cases/acp_ws_integration_additional_cases.rs");
