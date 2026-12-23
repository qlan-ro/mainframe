//! What the device-flow routes make of each GitHub outcome. `start` and
//! `poll_once` themselves are covered in `mainframe-github`'s `device_tests`.

use axum::http::StatusCode;
use mainframe_automations::credentials::KeychainState;
use mainframe_github::device::GithubDeviceFlow;
use serde_json::{Value, json};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::{device_flow_status_for, poll_and_respond, start_response};
use crate::credentials::test_support::World;
use crate::routes::automations_test_support::{
    AutomationsHarness, automations_ctx, automations_over,
};
use crate::test_support::body_json;

#[tokio::test]
async fn sign_in_is_offered_only_in_a_build_with_a_client_id() {
    // The client ID is injected: the shipped constant may or may not be set.
    for (client_id, configured) in [("", false), ("Iv23lixxxxxxxxxxxxxx", true)] {
        let answer = body_json(device_flow_status_for(client_id)).await.unwrap();
        let expected = json!({ "success": true, "data": { "configured": configured } });
        assert_eq!(answer, (StatusCode::OK, expected), "{client_id:?}");
    }
    let flow = GithubDeviceFlow::with_urls("http://unused", "http://unused", "").unwrap();
    let (status, body) = body_json(start_response(flow.start().await)).await.unwrap();
    assert_eq!(status, StatusCode::NOT_IMPLEMENTED);
    assert_eq!(body["success"], false);
    assert!(body["error"].as_str().unwrap().contains("client ID"));
}

/// Polls once against a GitHub that answers `reply`.
async fn poll(h: &AutomationsHarness, reply: &Value) -> Value {
    let (status, body) = poll_any(h, "dc-1", reply).await;
    assert_eq!(status, StatusCode::OK);
    body
}

async fn poll_any(h: &AutomationsHarness, code: &str, reply: &Value) -> (StatusCode, Value) {
    let server = MockServer::start().await;
    let token = Mock::given(method("POST")).and(path("/token"));
    let reply = ResponseTemplate::new(200).set_body_json(reply);
    token.respond_with(reply).mount(&server).await;
    let url = |path: &str| format!("{}/{path}", server.uri());
    let flow = GithubDeviceFlow::with_urls(url("device"), url("token"), "client").unwrap();
    let response = poll_and_respond(&flow, code, &h.engine).await;
    body_json(response).await.unwrap()
}

#[tokio::test]
async fn an_unfinished_sign_in_reports_its_state_and_stores_nothing() {
    let h = automations_ctx().await;
    for (reply, data) in [
        (
            json!({ "error": "authorization_pending" }),
            json!({ "status": "pending" }),
        ),
        (
            json!({ "error": "slow_down", "interval": 10 }),
            json!({ "status": "slow_down", "interval": 10 }),
        ),
        (
            json!({ "error": "slow_down" }),
            json!({ "status": "slow_down" }),
        ),
        (
            json!({ "error": "expired_token" }),
            json!({ "status": "expired" }),
        ),
        (
            json!({ "error": "access_denied" }),
            json!({ "status": "denied" }),
        ),
    ] {
        assert_eq!(poll(&h, &reply).await["data"], data, "{reply}");
    }
    assert!(h.engine.credential_labels().await.is_empty());
}

#[tokio::test]
async fn a_finished_sign_in_stores_the_token_and_never_echoes_it() {
    let h = automations_ctx().await;
    let reply = json!({
        "access_token": "ghu_secret", "refresh_token": "ghr_secret", "expires_in": 28800,
    });
    let expiry = mainframe_types::time::now_ms() + 28_800_000;
    let connected = json!({ "success": true, "data": { "status": "connected" } });
    assert_eq!(poll(&h, &reply).await, connected);

    let kind = h.engine.credential_kind("github").await.unwrap().unwrap();
    assert_eq!(serde_json::to_value(kind).unwrap(), "token");
    let stored = h.engine.credentials().get("github").await.unwrap().unwrap();
    assert_eq!(stored.token, "ghu_secret");
    assert_eq!(stored.refresh_token.as_deref(), Some("ghr_secret"));
    let drift = stored.expires_at.unwrap() - expiry;
    assert!((0..5_000).contains(&drift), "expiry is off by {drift} ms");

    // A classic token neither expires nor refreshes.
    let reply = json!({ "access_token": "ghu_classic" });
    assert_eq!(poll(&h, &reply).await, connected);
    let stored = h.engine.credentials().get("github").await.unwrap().unwrap();
    assert_eq!(stored.token, "ghu_classic");
    assert_eq!((stored.refresh_token, stored.expires_at), (None, None));
}

#[tokio::test]
async fn a_token_that_cannot_be_saved_yet_waits_for_the_next_poll() {
    let world = World::unregistered(KeychainState::Unavailable).await;
    let store = world.service.for_automations();
    let h = automations_over(store, tempfile::tempdir().unwrap()).await;
    let granted = json!({ "access_token": "ghu_secret" });
    // GitHub answers a used device code like this.
    let used = json!({ "error": "expired_token" });

    for reply in [&granted, &used] {
        let (status, body) = poll_any(&h, "dc-1", reply).await;
        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(body["code"], "plaintext_not_accepted");
        assert!(!body.to_string().contains("ghu_secret"));
    }
    let (_, other) = poll_any(&h, "dc-2", &used).await;
    assert_eq!(other["data"], json!({ "status": "expired" }));

    world.service.accept_plaintext(true).await.unwrap();
    assert_eq!(poll(&h, &used).await["data"]["status"], "connected");
    let stored = h.engine.credentials().get("github").await.unwrap().unwrap();
    assert_eq!(stored.token, "ghu_secret");
    assert_eq!(poll(&h, &used).await["data"]["status"], "expired");
}
