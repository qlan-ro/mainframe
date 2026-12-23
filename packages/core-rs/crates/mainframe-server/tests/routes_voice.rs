//! `/api/voice`: who may call it, what reaches OpenAI, and what comes back.

use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_runtime::auth::local_voice::local_voice_token;
use reqwest::Method;
use serde_json::{Value, json};
use wiremock::matchers::{body_partial_json, method, path};
use wiremock::{Mock, ResponseTemplate};

use crate::support::voice::{KEY, OFFER, SECRET, VoiceHarness, created, recording};
use crate::support::{TestServer, spawn_test_server};

const LIVE: &str = "/v1/live/sessions";
const TRANSCRIPTIONS: &str = "/v1/audio/transcriptions";

async fn start_as(server: &TestServer, token: Option<&str>, forwarded: Option<&str>) -> u16 {
    let mut request = reqwest::Client::new()
        .post(server.http_url("/api/voice/live"))
        .json(&json!({ "sdp": OFFER }));
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    if let Some(forwarded) = forwarded {
        request = request.header("X-Forwarded-For", forwarded);
    }
    request.send().await.unwrap().status().as_u16()
}

#[tokio::test]
async fn a_plain_localhost_call_cannot_spend_voice_money() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    let server = &voice.server;
    // What any local process gets by pairing itself over loopback.
    let paired = server.register_device_token(SECRET, "mobile-self").await;

    assert_eq!(start_as(server, None, None).await, 401);
    assert_eq!(start_as(server, Some("made-up"), None).await, 401);
    assert_eq!(start_as(server, Some(&paired), None).await, 401);
    assert!(voice.sent().await.is_empty(), "nothing reached OpenAI");

    let app = local_voice_token(SECRET).unwrap();
    assert_eq!(start_as(server, Some(&app), None).await, 200);
}

#[tokio::test]
async fn a_remote_device_uses_its_own_token_and_the_app_token_stays_local() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    let server = &voice.server;
    let phone = server.register_device_token(SECRET, "mobile-phone").await;
    let app = local_voice_token(SECRET).unwrap();
    let remote = Some("203.0.113.9");

    assert_eq!(start_as(server, None, remote).await, 401);
    assert_eq!(start_as(server, Some(&app), remote).await, 401);
    assert_eq!(start_as(server, Some(&phone), remote).await, 200);
}

#[tokio::test]
async fn every_voice_route_is_behind_the_gate() {
    let voice = VoiceHarness::with_key().await;
    let routes = [
        (Method::GET, "/status"),
        (Method::PUT, "/key"),
        (Method::DELETE, "/key"),
        (Method::POST, "/live"),
        (Method::DELETE, "/live/live_1"),
        (Method::POST, "/transcriptions"),
    ];
    for (verb, at) in routes {
        let url = voice.server.http_url(&format!("/api/voice{at}"));
        let response = reqwest::Client::new()
            .request(verb, url)
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 401, "{at}");
        let body: Value = response.json().await.unwrap();
        assert_eq!(body["code"], "voice_access_denied", "{at}");
    }
}

#[tokio::test]
async fn a_daemon_without_a_secret_offers_no_voice() {
    let server = spawn_test_server(None).await;
    assert_eq!(start_as(&server, None, None).await, 401);
}

#[tokio::test]
async fn the_daemon_fixes_instructions_events_and_storage() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    let (status, body) = voice.start().await;
    assert_eq!(status, 200);
    assert_eq!(
        body["data"],
        json!({ "sessionId": "live_1", "sdp": "v=0\r\no=- answer\r\n", "model": "gpt-live-1.2" })
    );

    let sent: Value = serde_json::from_slice(&voice.sent().await[0].1).unwrap();
    let session = &sent["session"];
    assert_eq!(session["model"], "gpt-live-1.2");
    assert_eq!(session["store"], false);
    assert_eq!(session["delegation"], json!({ "type": "client" }));
    assert_eq!(
        session["client"]["data_channel"]["allowed_client_events"],
        json!([
            "session.thinking.append",
            "session.commentary.append",
            "session.input_audio.mute",
            "session.input_audio.unmute",
            "session.close",
        ])
    );
    let instructions = session["instructions"].as_str().unwrap();
    for rule in [
        "Delegate every request",
        "Never claim that something is done",
        "Never say that something was approved",
    ] {
        assert!(instructions.contains(rule), "{rule}");
    }
    assert_eq!(sent["transport"], json!({ "type": "webrtc", "sdp": OFFER }));
}

#[tokio::test]
async fn a_client_cannot_name_instructions_model_or_events() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    for field in ["instructions", "model", "client", "session", "store"] {
        let body = json!({ "sdp": OFFER, field: "mine" });
        let (status, body) = voice.call(Method::POST, "/live", Some(body)).await;
        assert_eq!(
            (status, &body["code"]),
            (400, &json!("voice_invalid_request"))
        );
    }
    assert!(voice.sent().await.is_empty());
}

#[tokio::test]
async fn an_unavailable_model_falls_back_once() {
    let voice = VoiceHarness::with_key().await;
    let missing = ResponseTemplate::new(400).set_body_json(
        json!({ "error": { "code": "model_not_found", "message": "secret words" } }),
    );
    for (model, reply) in [
        ("gpt-live-1.2", missing),
        ("gpt-live-1.1", created("live_old")),
    ] {
        Mock::given(method("POST"))
            .and(path(LIVE))
            .and(body_partial_json(json!({ "session": { "model": model } })))
            .respond_with(reply)
            .mount(&voice.openai)
            .await;
    }
    let (status, body) = voice.start().await;
    assert_eq!(
        (status, &body["data"]["model"]),
        (200, &json!("gpt-live-1.1"))
    );
}

#[tokio::test]
async fn starting_a_second_session_ends_the_first() {
    let voice = VoiceHarness::with_key().await;
    Mock::given(method("POST"))
        .and(path(LIVE))
        .respond_with(created("live_1"))
        .up_to_n_times(1)
        .mount(&voice.openai)
        .await;
    voice.mock("POST", LIVE, created("live_2")).await;
    voice
        .mock(
            "POST",
            "/v1/live/sessions/live_1/hangup",
            ResponseTemplate::new(200),
        )
        .await;
    voice.start().await;
    voice.start().await;

    let paths: Vec<String> = voice.sent().await.into_iter().map(|(at, _)| at).collect();
    assert_eq!(paths, [LIVE, "/v1/live/sessions/live_1/hangup", LIVE]);
    let (_, status) = voice.call(Method::GET, "/status", None).await;
    assert_eq!(status["data"]["activeSessionId"], "live_2");
    // The replaced one is gone: its client cannot end its successor.
    let (code, _) = voice.call(Method::DELETE, "/live/live_1", None).await;
    assert_eq!(code, 404);
}

#[tokio::test]
async fn a_session_ends_on_request_at_the_limit_and_with_its_key() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    voice.start().await;
    // The provider refusing the hang-up does not keep the session alive here.
    let (code, _) = voice.call(Method::DELETE, "/live/live_1", None).await;
    assert_eq!(code, 200);
    voice.start().await;
    let (code, _) = voice.call(Method::DELETE, "/key", None).await;
    assert_eq!(code, 200);
    let (_, status) = voice.call(Method::GET, "/status", None).await;
    assert_eq!(status["data"]["activeSessionId"], Value::Null);
    assert_eq!(status["data"]["hasKey"], false);

    let short = VoiceHarness::with(|config| config.live_limit = Duration::from_millis(50)).await;
    short.set_key().await;
    short.mock("POST", LIVE, created("live_9")).await;
    short.start().await;
    short.wait_for("/v1/live/sessions/live_9/hangup").await;
}

#[tokio::test]
async fn a_session_id_that_could_change_a_url_is_refused() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("../files")).await;
    let (_, body) = voice.start().await;
    assert_eq!(body["code"], "voice_provider_unavailable");
}

#[tokio::test]
async fn provider_errors_become_stable_codes_without_their_body() {
    let cases = [
        (401, json!({}), "voice_key_rejected"),
        (
            429,
            json!({ "code": "insufficient_quota" }),
            "voice_quota_exceeded",
        ),
        (
            429,
            json!({ "type": "insufficient_quota", "code": "credit_balance_exhausted" }),
            "voice_quota_exceeded",
        ),
        (429, json!({}), "voice_rate_limited"),
        (404, json!({}), "voice_model_unavailable"),
        (400, json!({}), "voice_provider_refused"),
        (302, json!({}), "voice_provider_unavailable"),
        (500, json!({}), "voice_provider_unavailable"),
    ];
    for (status, mut error, code) in cases {
        let voice = VoiceHarness::with_key().await;
        error["message"] = json!(format!("raw words about {KEY}"));
        let reply = ResponseTemplate::new(status).set_body_json(json!({ "error": error }));
        voice.mock("POST", LIVE, reply).await;
        let (_, body) = voice.start().await;
        assert_eq!(body["code"], code, "{status}");
        let text = body.to_string();
        assert!(!text.contains("raw words") && !text.contains(KEY), "{text}");
    }
}

#[tokio::test]
async fn a_silent_provider_times_out() {
    let voice = VoiceHarness::with(|config| {
        config.live_timeout = Duration::from_millis(50);
        config.transcribe_timeout = Duration::from_millis(50);
    })
    .await;
    voice.set_key().await;
    let slow = || created("live_1").set_delay(Duration::from_secs(30));
    voice.mock("POST", LIVE, slow()).await;
    voice.mock("POST", TRANSCRIPTIONS, slow()).await;
    let (_, live) = voice.start().await;
    let audio = STANDARD.encode(b"x");
    let (_, text) = voice
        .call(Method::POST, "/transcriptions", Some(recording(&audio)))
        .await;
    assert_eq!(live["code"], "voice_provider_timeout");
    assert_eq!(text["code"], "voice_provider_timeout");
}

#[tokio::test]
async fn voice_without_a_key_says_so() {
    let voice = VoiceHarness::new().await;
    let (status, body) = voice.start().await;
    assert_eq!((status, &body["code"]), (409, &json!("voice_no_key")));
    let (status, _) = voice
        .call(Method::PUT, "/key", Some(json!({ "key": "short" })))
        .await;
    assert_eq!(status, 400);
}
