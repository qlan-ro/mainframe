//! Port tunnels shared across clients (`/api/tunnel/ports/*`): each client's
//! tab is a consumer, the tunnel survives the tab that opened it closing, and
//! stops when the last consumer releases it. An explicit stop still ends it for
//! everyone. The harness drives a stub `cloudflared`, never a real tunnel.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use reqwest::StatusCode;
use serde_json::{Value, json};
use support::{TestServer, TestServerOptions, TunnelStub, spawn_test_server_with};

const DAEMON_PORT: u16 = 31415;

async fn tunnel_server() -> TestServer {
    spawn_test_server_with(TestServerOptions {
        auth_secret: None,
        tunnel: Some(TunnelStub::Counting),
        port: DAEMON_PORT,
        ..TestServerOptions::default()
    })
    .await
}

async fn seed_chat(server: &TestServer) -> String {
    server
        .ctx
        .core
        .db
        .call(|db| {
            let project = db
                .projects
                .create("/tmp/port-tunnel-consumers", Some("p"))?;
            let chat = db.chats.create(&mainframe_types::chat::NewChat {
                project_id: project.id,
                adapter_id: "claude".to_string(),
                ..Default::default()
            })?;
            Ok(chat.id)
        })
        .await
        .unwrap()
}

async fn post(server: &TestServer, path: &str, body: Value) -> (StatusCode, Value) {
    let res = reqwest::Client::new()
        .post(server.http_url(path))
        .json(&body)
        .send()
        .await
        .unwrap();
    let status = res.status();
    (status, res.json().await.unwrap())
}

async fn tunnels(server: &TestServer) -> Value {
    let res = reqwest::get(server.http_url("/api/tunnel/ports"))
        .await
        .unwrap();
    let body: Value = res.json().await.unwrap();
    body["data"]["tunnels"].clone()
}

async fn start(server: &TestServer, chat_id: &str, consumer: &str) -> Value {
    let (status, body) = post(
        server,
        "/api/tunnel/ports/start",
        json!({ "port": 5173, "chatId": chat_id, "consumerId": consumer }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body
}

async fn release(server: &TestServer, consumer: &str) -> Value {
    let (status, body) = post(
        server,
        "/api/tunnel/ports/release",
        json!({ "port": 5173, "consumerId": consumer }),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body["data"].clone()
}

#[tokio::test]
async fn closing_the_originating_tab_keeps_the_second_clients_preview() {
    let server = tunnel_server().await;
    let chat_id = seed_chat(&server).await;

    let first = start(&server, &chat_id, "client-a:tab-1").await;
    let second = start(&server, &chat_id, "client-b:tab-7").await;
    assert_eq!(first["data"]["url"], second["data"]["url"]);
    assert_eq!(server.tunnel_spawn_count(), 1);

    // Client A closes the tab that started the tunnel.
    assert_eq!(
        release(&server, "client-a:tab-1").await,
        json!({ "released": true, "stopped": false })
    );
    let listed = tunnels(&server).await;
    assert_eq!(listed[0]["port"], 5173);
    assert_eq!(listed[0]["url"], first["data"]["url"]);

    // Client B leaves last: the tunnel is released.
    assert_eq!(
        release(&server, "client-b:tab-7").await,
        json!({ "released": true, "stopped": true })
    );
    assert_eq!(tunnels(&server).await, json!([]));
}

#[tokio::test]
async fn an_explicit_stop_ends_the_tunnel_for_every_consumer() {
    let server = tunnel_server().await;
    let chat_id = seed_chat(&server).await;
    start(&server, &chat_id, "client-a:tab-1").await;
    start(&server, &chat_id, "client-b:tab-7").await;

    let (status, _) = post(&server, "/api/tunnel/ports/stop", json!({ "port": 5173 })).await;
    assert_eq!(status, StatusCode::OK);

    assert_eq!(tunnels(&server).await, json!([]));
    assert_eq!(
        release(&server, "client-b:tab-7").await,
        json!({ "released": false, "stopped": false })
    );
}

#[tokio::test]
async fn a_start_without_a_consumer_keeps_the_tunnel_pinned() {
    let server = tunnel_server().await;
    let chat_id = seed_chat(&server).await;
    // An older client (or a chat chip) names no consumer.
    let (status, _) = post(
        &server,
        "/api/tunnel/ports/start",
        json!({ "port": 5173, "chatId": chat_id }),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    start(&server, &chat_id, "client-b:tab-7").await;

    assert_eq!(
        release(&server, "client-b:tab-7").await,
        json!({ "released": true, "stopped": false })
    );
    assert_eq!(tunnels(&server).await[0]["port"], 5173);
}

#[tokio::test]
async fn invalid_consumer_ids_are_rejected() {
    let server = tunnel_server().await;
    let chat_id = seed_chat(&server).await;
    let long = "x".repeat(201);
    for consumer in ["", long.as_str(), "tab\n1"] {
        let (status, body) = post(
            &server,
            "/api/tunnel/ports/start",
            json!({ "port": 5173, "chatId": chat_id, "consumerId": consumer }),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{consumer:?}");
        assert_eq!(body["error"], "Invalid consumerId");
        let (status, _) = post(
            &server,
            "/api/tunnel/ports/release",
            json!({ "port": 5173, "consumerId": consumer }),
        )
        .await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
    assert_eq!(server.tunnel_spawn_count(), 0);
}
