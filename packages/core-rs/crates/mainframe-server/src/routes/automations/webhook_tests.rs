//! Registering a webhook trigger and delivering to it, over the mounted app:
//! signature, then preset, then staleness, then replay dedup, then a run.

use hmac::{Hmac, KeyInit, Mac};
use reqwest::StatusCode;
use serde_json::{Value, json};
use sha2::Sha256;

use mainframe_automations::credentials::KeychainState;

use crate::credentials::test_support::World;
use crate::routes::automations_test_support::{
    AutomationsHarness, automations_ctx, automations_over, notify_body,
};
use crate::routes::route_test_support::answer;

/// An automation listening on `hook`, with the secret registering handed back.
async fn armed(h: &AutomationsHarness, hook: &str, preset: Value) -> (String, String) {
    let trigger = json!({ "kind": "webhook", "id": "wt", "hookId": hook, "preset": preset });
    let id = h.create(notify_body(hook, json!([trigger]))).await;
    let register = format!("POST /api/automations/{id}/webhooks/wt/register");
    let registered = h.client.data(&register, "").await;
    (id, registered["secret"].as_str().unwrap().to_string())
}

/// Posts `body` as GitHub would, signed with `secret`.
async fn deliver(
    h: &AutomationsHarness,
    (hook, secret): (&str, &str),
    delivery: Option<&str>,
    body: &str,
) -> (StatusCode, Value) {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(body.as_bytes());
    let signature = format!("sha256={}", hex::encode(mac.finalize().into_bytes()));
    let route = format!("POST /api/automation-webhooks/{hook}");
    let mut request = h.client.request(&route).body(body.to_string());
    request = request.header("x-hub-signature-256", signature);
    if let Some(delivery) = delivery {
        request = request.header("x-github-delivery", delivery);
    }
    answer(request).await
}

#[tokio::test]
async fn without_a_keychain_a_hook_is_armed_once_the_file_was_accepted() {
    let world = World::unregistered(KeychainState::Unavailable).await;
    let store = world.service.for_automations();
    let h = automations_over(store, tempfile::tempdir().unwrap()).await;
    let trigger = json!({ "kind": "webhook", "id": "wt", "hookId": "hook-1" });
    let id = h.create(notify_body("Watch", json!([trigger]))).await;
    let register = format!("POST /api/automations/{id}/webhooks/wt/register");
    let (status, body) = h.client.send(&register, "").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "plaintext_not_accepted");

    world.service.accept_plaintext(true).await.unwrap();
    let armed = h.client.data(&register, "").await;
    assert!(armed["secret"].is_string(), "{armed}");
}

#[tokio::test]
async fn registering_arms_the_hook_and_only_that_answer_has_the_secret() {
    let h = automations_ctx().await;
    let trigger = json!({ "kind": "webhook", "id": "wt", "hookId": "hook-1" });
    let id = h
        .create(notify_body("Deploy watch", json!([trigger])))
        .await;
    let read = format!("GET /api/automations/{id}");
    let registration = async || {
        let automation = h.client.data(&read, "").await;
        automation["definition"]["triggers"][0]["registration"].clone()
    };
    assert_eq!(registration().await, Value::Null, "not registered yet");
    let missing = format!(
        "POST /api/automations/ghost/webhooks/wt/register | | automation or webhook trigger not found
        POST /api/automations/{id}/webhooks/nope/register | | automation or webhook trigger not found"
    );
    h.client.assert_refused(404, &missing).await;

    let register = format!("POST /api/automations/{id}/webhooks/wt/register");
    let registered = h.client.data(&register, "").await;
    let secret = registered["secret"].as_str().unwrap();
    // The daemon has no public tunnel, so the URL is the local ingest endpoint.
    let port = h.client.ctx.core.port;
    let url = format!("http://127.0.0.1:{port}/api/automation-webhooks/hook-1");
    let armed = json!({ "hookId": "hook-1", "url": url, "lastDeliveryAt": null });
    assert_eq!(registration().await, armed);
    let mut with_secret = armed;
    with_secret["secret"] = json!(secret);
    assert_eq!(registered, with_secret);

    let push = r#"{"event":"push"}"#;
    for attempt in ["first delivery", "replay"] {
        let delivered = deliver(&h, ("hook-1", secret), Some("d-1"), push).await;
        let ok = (StatusCode::OK, json!({ "success": true }));
        assert_eq!(delivered, ok, "{attempt}");
        let runs = h.runs(&id).await;
        assert_eq!(runs.as_array().unwrap().len(), 1, "{attempt}");
    }
    let delivered = registration().await;
    assert!(delivered["lastDeliveryAt"].is_string(), "{delivered}");
    assert_eq!(delivered.get("secret"), None);
}

#[tokio::test]
async fn a_delivery_that_cannot_start_a_run_is_refused_or_dropped() {
    let h = automations_ctx().await;
    let (any, any_secret) = armed(&h, "any", Value::Null).await;
    let (opened, opened_secret) = armed(&h, "opened", json!("github_pr_opened")).await;
    let any_hook = ("any", any_secret.as_str());
    let stale_ms = mainframe_types::time::now_ms() - 11 * 60 * 1000;
    let stale = format!(r#"{{"event":"push","timestamp":{stale_ms},"id":"d-3"}}"#);
    let closed = r#"{"event":"pull_request","action":"closed","id":"77"}"#;
    let no_delivery =
        "webhook delivery missing a delivery id (X-GitHub-Delivery header or payload.id)";
    for (hook, delivery, body, status, error) in [
        (("nope", "s"), None, "{}", 404, "unknown webhook"),
        (
            ("any", "wrong"),
            Some("d-1"),
            "{}",
            401,
            "invalid signature",
        ),
        (
            any_hook,
            Some("d-5"),
            "not json",
            400,
            "invalid JSON payload",
        ),
        (any_hook, None, r#"{"event":"push"}"#, 400, no_delivery),
        (any_hook, None, &stale, 204, ""),
        (
            ("opened", opened_secret.as_str()),
            Some("d-2"),
            closed,
            204,
            "",
        ),
    ] {
        let (got, answer) = deliver(&h, hook, delivery, body).await;
        assert_eq!(got, status, "{body}");
        let expected = match error {
            "" => Value::Null,
            error => json!({ "success": false, "error": error }),
        };
        assert_eq!(answer, expected, "{body}");
    }
    for id in [any, opened] {
        assert_eq!(h.runs(&id).await, json!([]));
    }
}
