//! The HTTP surface: codes, the transport rule, and that no answer holds a value.

use std::sync::Arc;

use mainframe_automations::credentials::KeychainState;
use reqwest::StatusCode;
use serde_json::{Value, json};

use crate::credentials::test_support::{HOST, SECRET, World};
use crate::ctx::AppCtx;
use crate::routes::automations_test_support::{automations_over, notify_body};
use crate::routes::route_test_support::{RouteClient, answer};

async fn client(world: &World) -> RouteClient {
    let mut ctx = AppCtx::test_ctx();
    Arc::get_mut(&mut ctx).unwrap().services.credentials = Some(world.service.clone());
    RouteClient::start(ctx).await
}

fn create() -> Value {
    json!({ "action": "create", "name": "Example", "purpose": "agent", "hosts": [HOST],
            "access": "read" })
}

/// The approval body the app sends for the request with this id.
fn signed(world: &World, id: &str, value: Option<&str>) -> Value {
    let request = world.service.request(id).unwrap();
    let approval = world.app.sign(&request, value);
    let mut body = json!({ "keyId": approval.key_id, "signature": approval.signature });
    if let Some(value) = value {
        body["value"] = value.into();
    }
    body
}

#[tokio::test]
async fn a_credential_lives_its_whole_life_without_an_answer_holding_its_value() {
    let world = World::new().await;
    let client = client(&world).await;
    let mut answers = Vec::new();

    let ask = "POST /api/credentials/requests";
    let request = client.data(ask, json!({ "change": create() })).await;
    assert_eq!(request["action"], "create");
    assert_eq!(request["value"], "with_approval");
    assert_eq!(request["credential"]["hosts"], json!([HOST]));
    let id = request["id"].as_str().unwrap();
    let approve = format!("POST /api/credentials/requests/{id}/approve");
    let approval = signed(&world, id, Some(SECRET));
    let applied = client.data(&approve, &approval).await;
    let credential = applied["credential"]["id"].as_str().unwrap().to_string();

    let grant = json!({ "change": { "action": "grant", "credentialId": credential, "access": "read",
        "grantee": { "kind": "bot", "id": world.finch.0 }, "duration": "always" } });
    let request = client.data(ask, grant).await;
    let id = request["id"].as_str().unwrap();
    let path = format!("POST /api/credentials/requests/{id}/approve");
    let applied = client.data(&path, signed(&world, id, None)).await;
    let grant = applied["grant"]["id"].as_str().unwrap().to_string();

    let one = format!("/api/credentials/{credential}");
    answers.push(client.data("GET /api/credentials", "").await);
    answers.push(client.data("GET /api/credentials/status", "").await);
    answers.push(client.data("GET /api/credentials/requests", "").await);
    answers.push(client.data(&format!("GET {one}/grants"), "").await);
    assert_eq!(answers[3][0]["grantee"]["id"], json!(world.finch.0));
    let renamed = json!({ "name": "Renamed" });
    let unsigned = client.send(&format!("PATCH {one}"), renamed).await;
    assert_eq!(unsigned.0, StatusCode::METHOD_NOT_ALLOWED);
    assert!(answers.iter().all(|a| !a.to_string().contains(SECRET)));

    let removed = client
        .send(&format!("DELETE {one}/grants/{grant}"), "")
        .await;
    assert_eq!(removed.0, StatusCode::OK);
    let removed = client.send(&format!("DELETE {one}"), "").await;
    assert_eq!(removed.0, StatusCode::OK);
    assert_eq!(client.data("GET /api/credentials", "").await, json!([]));
}

#[tokio::test]
async fn a_value_or_a_key_from_the_network_needs_https() {
    const AUTH: &str = "credentials-test-secret-at-least-32-chars";
    let world = World::new().await;
    let mut ctx = AppCtx::test_ctx();
    let ctx_mut = Arc::get_mut(&mut ctx).unwrap();
    ctx_mut.services.credentials = Some(world.service.clone());
    ctx_mut.core.auth_secret = Some(AUTH.into());
    let paired = ctx.core.db.call(|db| db.devices.add("phone", "Phone"));
    paired.await.unwrap();
    let token = mainframe_runtime::auth::generate_token(AUTH, "phone", Some(0));
    let client = RouteClient::start(ctx).await;
    let forwarded = |route: &str, scheme: Option<&str>, body: &Value| {
        let mut request = client
            .request(route)
            .header("x-forwarded-for", "203.0.113.7")
            .header("content-type", "application/json")
            .bearer_auth(&token)
            .body(body.to_string());
        if let Some(scheme) = scheme {
            request = request.header("x-forwarded-proto", scheme);
        }
        answer(request)
    };
    let ask = "POST /api/credentials/requests";
    let with_value = json!({ "change": create(), "value": SECRET });
    for scheme in [None, Some("http")] {
        let (status, body) = forwarded(ask, scheme, &with_value).await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        assert_eq!(body["code"], "insecure_transport");
        assert!(!body.to_string().contains(SECRET));
    }
    assert!(world.service.requests().is_empty());

    let (status, body) = forwarded(ask, None, &json!({ "change": create() })).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let id = body["data"]["id"].as_str().unwrap();
    let approve = format!("POST /api/credentials/requests/{id}/approve");
    let approval = signed(&world, id, Some(SECRET));
    let (_, body) = forwarded(&approve, Some("http"), &approval).await;
    assert_eq!(body["code"], "insecure_transport");
    let key = json!({ "publicKey": world.app.public_key() });
    let (_, body) = forwarded("POST /api/credentials/key", None, &key).await;
    assert_eq!(body["code"], "insecure_transport");
    let (status, _) = forwarded(&approve, Some("https"), &approval).await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn refusals_carry_a_code_and_never_quote_the_body() {
    let world = World::unregistered(KeychainState::Unavailable).await;
    let client = client(&world).await;
    let ask = "POST /api/credentials/requests";
    let refused = async |route: &str, body: Value| {
        let (status, answer) = client.send(route, body).await;
        assert!(!answer.to_string().contains(SECRET), "{answer}");
        (
            status.as_u16(),
            answer["code"].as_str().unwrap().to_string(),
        )
    };
    let case = |status: u16, code: &str| (status, code.to_string());

    let sent = json!({ "change": create(), "value": SECRET });
    assert_eq!(refused(ask, sent).await, case(403, "device_token_required"));
    let asked = json!({ "change": create() });
    assert_eq!(
        refused(ask, asked.clone()).await,
        case(409, "signing_key_missing")
    );
    let key = world.app.public_key();
    world.service.register_key(&key).await.unwrap();
    let status = client.data("GET /api/credentials/status", "").await;
    assert_eq!(status["storage"], "unavailable");
    assert!(status["signingKey"]["keyId"].is_string());
    assert_eq!(
        refused(ask, asked.clone()).await,
        case(409, "plaintext_not_accepted")
    );

    let accept = json!({ "accepted": true });
    let status = client.data("PUT /api/credentials/plaintext", accept).await;
    assert_eq!(status["storage"], "plaintext");
    client.data(ask, asked).await;

    let misplaced = json!({ "change": create(), "value": { "nested": SECRET } });
    assert_eq!(refused(ask, misplaced).await, case(400, "invalid_body"));
    let mut unknown = create();
    unknown["note"] = SECRET.into();
    let unknown = json!({ "change": unknown });
    assert_eq!(refused(ask, unknown).await, case(400, "invalid_body"));
    let gone = "POST /api/credentials/requests/none/approve";
    assert_eq!(
        refused(gone, json!({})).await,
        case(404, "request_not_found")
    );

    world.keychain.set_state(KeychainState::Locked);
    let status = client.data("GET /api/credentials/status", "").await;
    assert_eq!(status["storage"], "locked");
}

#[tokio::test]
async fn an_automation_label_in_a_locked_keychain_is_not_reported_missing() {
    let world = World::new().await;
    let store = world.service.for_automations();
    let h = automations_over(store, tempfile::tempdir().unwrap()).await;
    let github = "/api/automation-credentials/github";
    let put = json!({ "token": SECRET });
    h.client.data(&format!("PUT {github}"), &put).await;
    assert_eq!(world.service.list().await.unwrap()[0].name, "github");

    world.keychain.set_state(KeychainState::Locked);
    for route in ["GET", "PUT", "DELETE"] {
        let (status, body) = h.client.send(&format!("{route} {github}"), &put).await;
        assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE, "{route}");
        assert_eq!(body["code"], "keychain_locked", "{route}");
    }
    let labels = h.client.data("GET /api/automation-credentials", "").await;
    assert_eq!(labels, json!({ "labels": ["github"] }));
}

#[tokio::test]
async fn a_web_page_can_neither_register_a_key_nor_read_anything() {
    let world = World::unregistered(KeychainState::Available).await;
    let client = client(&world).await;
    let key = json!({ "publicKey": world.app.public_key() }).to_string();
    let send = async |route: &str, headers: &[(&str, &str)]| {
        let mut request = client.request(route);
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        if route.starts_with("POST") {
            request = request.body(key.clone());
        }
        let (status, body) = answer(request).await;
        (
            status.as_u16(),
            body["code"].as_str().unwrap_or_default().to_string(),
        )
    };
    let register = "POST /api/credentials/key";
    let json = ("content-type", "application/json");
    let page = ("origin", "https://page.example");
    let rebound = ("host", "page.example:31415");
    let text = ("content-type", "text/plain");
    let app = ("origin", "tauri://localhost");
    for (route, headers, status, code) in [
        (register, &[page, text][..], 403, "origin_not_allowed"),
        (register, &[page, json], 403, "origin_not_allowed"),
        (
            register,
            &[("origin", "null"), json],
            403,
            "origin_not_allowed",
        ),
        (register, &[rebound, json], 403, "host_not_allowed"),
        (register, &[app, json], 403, "origin_not_allowed"),
        (register, &[text], 415, "json_required"),
        (register, &[], 415, "json_required"),
        ("GET /api/credentials", &[page], 403, "origin_not_allowed"),
        ("GET /api/credentials", &[rebound], 403, "host_not_allowed"),
        (
            "DELETE /api/credentials/c1",
            &[page],
            403,
            "origin_not_allowed",
        ),
    ] {
        let expected = (status, code.to_string());
        assert_eq!(send(route, headers).await, expected, "{route} {headers:?}");
    }
    assert_eq!(world.service.status().await.unwrap().signing_key, None);
    assert_eq!(send("GET /api/credentials", &[app]).await.0, 200);
}

#[tokio::test]
async fn arming_a_webhook_without_a_keychain_says_what_to_accept() {
    let world = World::unregistered(KeychainState::Unavailable).await;
    let store = world.service.for_automations();
    let h = automations_over(store, tempfile::tempdir().unwrap()).await;
    let trigger = json!([{ "kind": "webhook", "id": "wt", "hookId": "hook-1" }]);
    let id = h.create(notify_body("Watch", trigger)).await;
    let register = format!("POST /api/automations/{id}/webhooks/wt/register");
    let (status, body) = h.client.send(&register, "").await;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(body["code"], "plaintext_not_accepted");

    world.service.accept_plaintext(true).await.unwrap();
    let armed = h.client.data(&register, "").await;
    assert!(armed["secret"].is_string());
}
