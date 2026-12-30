//! The voice key: set only by a signed approval, read from the keychain.

use mainframe_automations::credentials::KeychainState;
use reqwest::Method;
use serde_json::{Value, json};
use wiremock::Mock;
use wiremock::matchers::{header, method, path};

use crate::support::voice::voice_credentials::create_voice_key;
use crate::support::voice::{KEY, SECRET, VoiceHarness, created};

const LIVE: &str = "/v1/live/sessions";
const HOST: &str = "api.openai.com";

async fn has_key(voice: &VoiceHarness) -> Value {
    let (_, status) = voice.call(Method::GET, "/status", None).await;
    status["data"]["hasKey"].clone()
}

#[tokio::test]
async fn an_unsigned_key_is_never_taken() {
    let voice = VoiceHarness::new().await;
    let body = json!({ "key": KEY });
    let put = voice.request(Method::PUT, "/key").json(&body);
    assert_eq!(put.send().await.unwrap().status(), 405);

    let ask = json!({ "change": create_voice_key(HOST) });
    let (_, asked) = voice.credentials_call("/requests", &ask).await;
    let approve = format!(
        "/requests/{}/approve",
        asked["data"]["id"].as_str().unwrap()
    );
    let unsigned = json!({ "value": KEY });
    let (_, refused) = voice.credentials_call(&approve, &unsigned).await;
    assert_eq!(refused["code"], "signature_missing");
    assert_eq!(has_key(&voice).await, false);
    let (_, start) = voice.start().await;
    assert_eq!(start["code"], "voice_no_key");
}

#[tokio::test]
async fn an_approved_key_pays_for_voice_from_the_keychain_until_it_is_deleted() {
    let voice = VoiceHarness::with_key().await;
    assert_eq!(voice.credentials.keychain.labels().len(), 1);
    assert_eq!(has_key(&voice).await, true);
    Mock::given(method("POST"))
        .and(path(LIVE))
        .and(header("authorization", format!("Bearer {KEY}")))
        .respond_with(created("live_1"))
        .mount(&voice.openai)
        .await;
    assert_eq!(voice.start().await.0, 200);

    let (status, _) = voice.call(Method::DELETE, "/key", None).await;
    assert_eq!(status, 200);
    assert!(voice.credentials.keychain.labels().is_empty());
    assert_eq!(has_key(&voice).await, false);
    assert_eq!(voice.active().await, Value::Null);
    assert_eq!(voice.call(Method::DELETE, "/key", None).await.0, 200);
}

#[tokio::test]
async fn deleting_the_credential_ends_the_session_it_pays_for() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    voice.start().await;
    let id = voice.credentials.service.list().await.unwrap()[0]
        .id
        .clone();
    let url = voice.server.http_url(&format!("/api/credentials/{id}"));
    let deleted = reqwest::Client::new().delete(url).send().await.unwrap();
    assert_eq!(deleted.status(), 200);
    assert_eq!(voice.active().await, Value::Null);
}

#[tokio::test]
async fn a_locked_keychain_or_another_host_says_what_to_do() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    voice.start().await;
    voice.credentials.keychain.set_state(KeychainState::Locked);
    let (status, body) = voice.start().await;
    assert_eq!((status, &body["code"]), (503, &json!("voice_key_locked")));
    let (_, body) = voice.call(Method::DELETE, "/key", None).await;
    assert_eq!(body["code"], "voice_key_locked");
    assert_eq!(has_key(&voice).await, true);
    assert_eq!(voice.active().await, Value::Null, "the session ends anyway");

    let elsewhere = VoiceHarness::new().await;
    elsewhere.set_key_for("api.example.com").await;
    let (status, body) = elsewhere.start().await;
    assert_eq!(
        (status, &body["code"]),
        (409, &json!("voice_key_wrong_host"))
    );
    assert!(elsewhere.sent().await.is_empty());
}

#[tokio::test]
async fn a_phone_sends_the_key_and_the_mac_approves_it() {
    let voice = VoiceHarness::new().await;
    voice
        .credentials
        .db
        .call(|db| db.devices.add("phone", "Phone"))
        .await
        .unwrap();
    let token = voice.server.register_device_token(SECRET, "phone").await;
    let ask = |key: &str| {
        let url = voice.server.http_url("/api/credentials/requests");
        let request = reqwest::Client::new().post(url).bearer_auth(&token);
        let request = request.header("x-forwarded-for", "203.0.113.9");
        let request = request.header("x-forwarded-proto", "https");
        request.json(&json!({ "change": create_voice_key(HOST), "value": key }))
    };
    let malformed = ask("too short").send().await.unwrap();
    assert_eq!(
        malformed.json::<Value>().await.unwrap()["code"],
        "invalid_value"
    );

    let asked: Value = ask(KEY).send().await.unwrap().json().await.unwrap();
    assert_eq!(asked["data"]["valueFrom"]["deviceName"], "Phone", "{asked}");
    let id = asked["data"]["id"].as_str().unwrap();
    let approval = voice.credentials.approval(id, None);
    let (status, _) = voice
        .credentials_call(&format!("/requests/{id}/approve"), &approval)
        .await;
    assert_eq!((status, has_key(&voice).await), (200, json!(true)));
}

#[tokio::test]
async fn a_project_worker_takes_no_voice_key() {
    let voice = VoiceHarness::on_worker(false, |_| {}).await;
    let ask = json!({ "change": create_voice_key(HOST) });
    let (status, body) = voice.credentials_call("/requests", &ask).await;
    assert_eq!((status, &body["code"]), (403, &json!("voice_not_offered")));
}
