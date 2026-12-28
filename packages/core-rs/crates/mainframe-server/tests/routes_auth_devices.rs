//! Paired devices and their push tokens (`routes/auth/devices.rs`).

use super::*;

// ── devices ──────────────────────────────────────────────────────────────────

#[tokio::test]
async fn devices_lists_paired_devices() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    server
        .ctx
        .core
        .db
        .call(|db| {
            db.devices.add("mobile-l1", "iPhone")?;
            db.devices.add("mobile-l2", "iPad")
        })
        .await
        .unwrap();
    let body: serde_json::Value = client()
        .get(server.http_url("/api/auth/devices"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(body["data"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn delete_device_removes_it() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    server
        .ctx
        .core
        .db
        .call(|db| db.devices.add("mobile-del", "iPhone"))
        .await
        .unwrap();
    let resp = client()
        .delete(server.http_url("/api/auth/devices/mobile-del"))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let remaining = server
        .ctx
        .core
        .db
        .call(|db| db.devices.get_all())
        .await
        .unwrap();
    assert_eq!(remaining.len(), 0);
}

#[tokio::test]
async fn delete_device_unregisters_push() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = server.register_device_token(SECRET, "mobile-push").await;
    // Register a push token (loopback + bearer → 200).
    let reg = client()
        .post(server.http_url("/api/auth/register-push"))
        .header("Authorization", format!("Bearer {token}"))
        .json(&json!({ "deviceId": "mobile-push", "pushToken": "tok" }))
        .send()
        .await
        .unwrap();
    assert_eq!(reg.status(), StatusCode::OK);
    assert!(server.ctx.services.push.has_registered_devices());

    client()
        .delete(server.http_url("/api/auth/devices/mobile-push"))
        .send()
        .await
        .unwrap();
    assert!(!server.ctx.services.push.has_registered_devices());
}

#[tokio::test]
async fn delete_device_closes_its_open_sockets_and_no_others() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let adapter = mainframe_adapter_mock::MockCliAdapter::default();
    let registry = &server.ctx.core.adapter_registry;
    registry.register(std::sync::Arc::new(adapter));
    let lost = server.register_device_token(SECRET, "mobile-lost").await;
    let kept = server.register_device_token(SECRET, "mobile-kept").await;
    let open = async |path: &str, token: &str| {
        let target = format!("{path}?token={token}");
        support::WsClient::connect(server.addr, &target, Some("203.0.113.7"))
            .await
            .unwrap()
    };
    let mut lost_sockets = [open("/", &lost).await, open("/acp/mock-cli", &lost).await];
    let mut kept_socket = open("/", &kept).await;

    let removed = client()
        .delete(server.http_url("/api/auth/devices/mobile-lost"))
        .send();
    assert_eq!(removed.await.unwrap().status(), StatusCode::OK);

    for socket in &mut lost_sockets {
        let end = async { while socket.read_text().await.is_some() {} };
        tokio::time::timeout(std::time::Duration::from_secs(5), end)
            .await
            .expect("a removed device keeps no socket");
    }
    let ask = json!({ "type": "subscribe", "chatId": "c1" });
    kept_socket.send_json(&ask).await;
    kept_socket.wait_for("subscribe:ack").await;
}

async fn is_accepted(server: &support::TestServer, token: &str) -> bool {
    let status = client()
        .get(server.http_url("/api/auth/status"))
        .bearer_auth(token)
        .send();
    let body: serde_json::Value = status.await.unwrap().json().await.unwrap();
    body["data"]["valid"].as_bool().unwrap()
}

#[tokio::test]
async fn pairing_again_never_revives_a_token_from_before_a_removal() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let device = format!("mobile-{UUID}");
    let mut revoked: Vec<String> = (0..4)
        .map(|epoch| mainframe_runtime::auth::generate_token(SECRET, &device, Some(epoch)))
        .collect();
    for _ in 0..3 {
        let paired = confirm_ok(&server, "iPhone").await;
        let token = paired["data"]["token"].as_str().unwrap().to_owned();
        assert!(is_accepted(&server, &token).await);
        for old in &revoked {
            assert!(!is_accepted(&server, old).await);
        }
        let removed = client()
            .delete(server.http_url(&format!("/api/auth/devices/{device}")))
            .send();
        assert_eq!(removed.await.unwrap().status(), StatusCode::OK);
        revoked.push(token);
    }
}

// ── register-push ────────────────────────────────────────────────────────────

#[tokio::test]
async fn register_push_401_without_bearer_non_localhost() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let resp = client()
        .post(server.http_url("/api/auth/register-push"))
        .header("X-Forwarded-For", "192.168.1.100")
        .json(&json!({ "deviceId": "mobile-x", "pushToken": "tok" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn register_push_403_on_device_mismatch() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = server.register_device_token(SECRET, "mobile-a").await;
    let resp = client()
        .post(server.http_url("/api/auth/register-push"))
        .header("X-Forwarded-For", "192.168.1.100")
        .header("Authorization", format!("Bearer {token}"))
        .json(&json!({ "deviceId": "mobile-b", "pushToken": "tok" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn register_push_200_when_authenticated_and_matching() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = server.register_device_token(SECRET, "mobile-a").await;
    let resp = client()
        .post(server.http_url("/api/auth/register-push"))
        .header("X-Forwarded-For", "192.168.1.100")
        .header("Authorization", format!("Bearer {token}"))
        .json(&json!({ "deviceId": "mobile-a", "pushToken": "tok" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let saved = server
        .ctx
        .core
        .db
        .call(|db| db.devices.push_tokens())
        .await
        .unwrap();
    assert_eq!(
        saved,
        [("mobile-a".to_string(), "tok".to_string())],
        "survives a restart"
    );
}

#[tokio::test]
async fn register_push_localhost_without_bearer_401() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let resp = client()
        .post(server.http_url("/api/auth/register-push"))
        .json(&json!({ "deviceId": "mobile-x", "pushToken": "tok" }))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn unregister_push_forgets_the_callers_token() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = server.register_device_token(SECRET, "mobile-a").await;
    let bearer = format!("Bearer {token}");
    let push = server.http_url("/api/auth/register-push");
    let body = json!({ "deviceId": "mobile-a", "pushToken": "tok" });
    let reg = client()
        .post(&push)
        .header("Authorization", &bearer)
        .json(&body)
        .send();
    assert_eq!(reg.await.unwrap().status(), StatusCode::OK);

    let unreg = client()
        .delete(&push)
        .header("Authorization", &bearer)
        .send();
    assert_eq!(unreg.await.unwrap().status(), StatusCode::OK);

    assert!(!server.ctx.services.push.has_registered_devices());
    let saved = server.ctx.core.db.call(|db| db.devices.push_tokens()).await;
    assert!(saved.unwrap().is_empty(), "a restart must not restore it");
}
