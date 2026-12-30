//! A strict daemon (the personal worker over SSH) gives loopback callers no
//! bypass: only the local pairing key or a device token gets past `/health`
//! and the pairing exchange.

use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;

use mainframe_db::DatabaseManager;
use mainframe_runtime::auth::local_pairing::{LOCAL_PAIRING_HEADER, local_pairing_key};
use mainframe_server::build_app;
use mainframe_server::ctx::AppCtx;
use mainframe_server::db::Db;
use reqwest::StatusCode;
use serde_json::{Value, json};
use tokio::net::TcpListener;

use crate::support::{WsClient, spawn_test_server};

const SECRET: &str = "strict-secret-key-at-least-32-chars-long";
const UUID: &str = "11111111-2222-4333-8444-555555555555";

async fn spawn_strict() -> (SocketAddr, tempfile::TempDir) {
    let dir = tempfile::tempdir().unwrap();
    let db = Db::spawn(|| DatabaseManager::open(Path::new(":memory:"))).unwrap();
    let ctx = AppCtx::test_builder(db, dir.path().to_path_buf())
        .auth_secret(Some(SECRET.into()))
        .strict_auth(true)
        .build()
        .unwrap();
    let app = build_app(Arc::new(ctx));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
    });
    (addr, dir)
}

fn pair_request(addr: SocketAddr) -> reqwest::RequestBuilder {
    reqwest::Client::new()
        .post(format!("http://{addr}/api/auth/pair"))
        .json(&json!({}))
}

async fn health(url: String) -> Value {
    reqwest::get(url).await.unwrap().json().await.unwrap()
}

#[tokio::test]
async fn health_reports_strict_mode_only_on_a_strict_daemon() {
    let (addr, _dir) = spawn_strict().await;
    let strict = health(format!("http://{addr}/health")).await;
    assert_eq!(strict["strictAuth"], true);

    let normal = spawn_test_server(Some(SECRET.into())).await;
    let body = health(normal.http_url("/health")).await;
    assert!(body.get("strictAuth").is_none(), "{body}");
}

#[tokio::test]
async fn loopback_callers_need_the_pairing_key_or_a_token() {
    let (addr, _dir) = spawn_strict().await;
    let key = local_pairing_key(SECRET).unwrap();
    let devices = format!("http://{addr}/api/auth/devices");
    let client = reqwest::Client::new();
    let rejected = [
        ("anonymous pair", pair_request(addr)),
        (
            "wrong key",
            pair_request(addr).header(LOCAL_PAIRING_HEADER, local_pairing_key("x").unwrap()),
        ),
        (
            "key through a proxy",
            pair_request(addr)
                .header(LOCAL_PAIRING_HEADER, &key)
                .header("X-Forwarded-For", "203.0.113.9"),
        ),
        ("anonymous api", client.get(&devices)),
        (
            "key on another route",
            client.get(&devices).header(LOCAL_PAIRING_HEADER, &key),
        ),
    ];
    for (case, request) in rejected {
        let status = request.send().await.unwrap().status();
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{case}");
    }
    assert_eq!(WsClient::connect(addr, "/", None).await.err(), Some(401));
}

#[tokio::test]
async fn a_bootstrap_code_pairs_a_client_that_then_uses_its_token() {
    let (addr, _dir) = spawn_strict().await;
    let key = local_pairing_key(SECRET).unwrap();
    let minted: Value = pair_request(addr)
        .header(LOCAL_PAIRING_HEADER, key)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let code = minted["data"]["pairingCode"].as_str().unwrap();
    let confirmed: Value = reqwest::Client::new()
        .post(format!("http://{addr}/api/auth/confirm"))
        .json(&json!({ "pairingCode": code, "clientDeviceId": UUID }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let token = confirmed["data"]["token"].as_str().unwrap();

    let devices = reqwest::Client::new()
        .get(format!("http://{addr}/api/auth/devices"))
        .bearer_auth(token)
        .send()
        .await
        .unwrap();
    assert_eq!(devices.status(), StatusCode::OK);
    let another = pair_request(addr).bearer_auth(token).send().await.unwrap();
    assert_eq!(another.status(), StatusCode::OK);
    assert!(
        WsClient::connect(addr, &format!("/?token={token}"), None)
            .await
            .is_ok()
    );
}
