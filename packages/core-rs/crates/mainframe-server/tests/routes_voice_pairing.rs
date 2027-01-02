//! Which paired devices may use voice.

use mainframe_runtime::auth::local_pairing::{LOCAL_PAIRING_HEADER, local_pairing_key};
use mainframe_runtime::auth::local_voice::local_voice_token;
use serde_json::{Value, json};

use crate::routes_voice::start_as;
use crate::support::TestServer;
use crate::support::voice::{SECRET, VoiceHarness, created};

const LIVE: &str = "/v1/live/sessions";
const REMOTE: &str = "203.0.113.9";

/// Pairs a device the way a program on this computer can, showing `proof` or nothing.
async fn pair_here(server: &TestServer, device: u8, proof: Option<(&str, String)>) -> String {
    let client = reqwest::Client::new();
    let mut ask = client.post(server.http_url("/api/auth/pair"));
    if let Some((name, value)) = proof {
        ask = ask.header(name, value);
    }
    let asked: Value = ask.send().await.unwrap().json().await.unwrap();
    let device = json!({
        "pairingCode": asked["data"]["pairingCode"],
        "clientDeviceId": format!("11111111-2222-4333-8444-5555555555{device:02}"),
    });
    let confirm = client.post(server.http_url("/api/auth/confirm"));
    let confirmed = confirm.json(&device).send().await.unwrap();
    let confirmed: Value = confirmed.json().await.unwrap();
    confirmed["data"]["token"].as_str().unwrap().to_string()
}

async fn assert_trusted(server: &TestServer, token: &str) {
    let request = reqwest::Client::new().get(server.http_url("/api/projects"));
    let request = request.header("X-Forwarded-For", REMOTE).bearer_auth(token);
    assert_eq!(request.send().await.unwrap().status(), 200);
}

#[tokio::test]
async fn a_device_paired_without_the_owner_cannot_spend_voice_money() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    let server = &voice.server;
    let remote = Some(REMOTE);
    let bearer = |token: &str| ("authorization", format!("Bearer {token}"));

    let alone = pair_here(server, 1, None).await;
    let made_up = pair_here(server, 2, Some(bearer("made-up"))).await;
    let through_it = pair_here(server, 3, Some(bearer(&alone))).await;
    for token in [&alone, &made_up, &through_it] {
        assert_trusted(server, token).await;
        assert_eq!(start_as(server, Some(token), remote).await, 401);
    }
    assert!(voice.sent().await.is_empty(), "nothing reached OpenAI");

    let phone = server.register_device_token(SECRET, "mobile-phone").await;
    for proof in [
        bearer(&local_voice_token(SECRET).unwrap()),
        (LOCAL_PAIRING_HEADER, local_pairing_key(SECRET).unwrap()),
        bearer(&phone),
    ] {
        let paired = pair_here(server, 4, Some(proof)).await;
        assert_eq!(start_as(server, Some(&paired), remote).await, 200);
    }
}
