use super::*;

#[tokio::test]
async fn status_returns_invalid_for_bad_token() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let body: serde_json::Value = client()
        .get(server.http_url("/api/auth/status"))
        .header("Authorization", "Bearer bad-token")
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(body["data"]["valid"], false);
}

#[tokio::test]
async fn status_validates_a_token() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = server.register_device_token(SECRET, "mobile-status").await;
    let body: serde_json::Value = client()
        .get(server.http_url("/api/auth/status"))
        .header("Authorization", format!("Bearer {token}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(body["data"]["valid"], true);
}

#[tokio::test]
async fn status_invalid_for_missing_device_row() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = mainframe_runtime::auth::generate_token(SECRET, "mobile-ghost", Some(1));
    let body: serde_json::Value = client()
        .get(server.http_url("/api/auth/status"))
        .header("Authorization", format!("Bearer {token}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(body["data"]["valid"], false);
}

#[tokio::test]
async fn status_invalid_for_stale_epoch() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let token = server.register_device_token(SECRET, "mobile-stale").await;
    server
        .ctx
        .core
        .db
        .call(|db| db.devices.increment_auth_epoch("mobile-stale"))
        .await
        .unwrap();
    let body: serde_json::Value = client()
        .get(server.http_url("/api/auth/status"))
        .header("Authorization", format!("Bearer {token}"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(body["data"]["valid"], false);
}

// ── pair-status ──────────────────────────────────────────────────────────────

#[tokio::test]
async fn pair_status_returns_false_before_consumption() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let resp = client()
        .get(server.http_url("/api/auth/pair-status?code=ZZZ123"))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value = resp.json().await.unwrap();
    assert_eq!(body["data"]["paired"], false);
}

#[tokio::test]
async fn pair_status_400_on_malformed_code() {
    let server = spawn_test_server(Some(SECRET.to_string())).await;
    let resp = client()
        .get(server.http_url("/api/auth/pair-status?code=bad!"))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
}
