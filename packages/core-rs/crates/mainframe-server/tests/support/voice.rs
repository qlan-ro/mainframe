//! A voice service pointed at a local stand-in for OpenAI.
#![allow(dead_code, reason = "Each target uses a subset of these helpers")]

#[path = "voice_credentials.rs"]
pub mod voice_credentials;

use std::sync::Arc;
use std::time::Duration;

use mainframe_runtime::auth::local_voice::local_voice_token;
use mainframe_server::voice::{VoiceConfig, VoiceService};
use reqwest::{Method, RequestBuilder};
use serde_json::{Value, json};
use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use self::voice_credentials::{VoiceCredentials, create_voice_key};
pub use super::voice_provider::Ending;
use super::voice_provider::OpenAiFront;
use super::{TestServer, TestServerOptions, VoiceServices, spawn_test_server_with};

pub const SECRET: &str = "voice-secret-key-at-least-32-chars-long";
pub const KEY: &str = "sk-test-0123456789abcdefghij";
pub const OFFER: &str = "v=0\r\no=- offer\r\n";

pub struct VoiceHarness {
    pub openai: MockServer,
    pub server: TestServer,
    pub credentials: VoiceCredentials,
    front: OpenAiFront,
}

pub fn created(id: &str) -> ResponseTemplate {
    ResponseTemplate::new(201).set_body_json(json!({
        "session": { "id": id },
        "transport": { "type": "webrtc", "sdp": "v=0\r\no=- answer\r\n" },
    }))
}

impl VoiceHarness {
    pub async fn new() -> Self {
        Self::with(|_| {}).await
    }

    pub async fn with(tune: impl FnOnce(&mut VoiceConfig)) -> Self {
        Self::on_worker(true, tune).await
    }

    pub async fn on_worker(personal: bool, tune: impl FnOnce(&mut VoiceConfig)) -> Self {
        let openai = MockServer::start().await;
        let front = OpenAiFront::spawn(openai.uri()).await;
        let mut config = VoiceConfig {
            stand_in: Some(front.url.clone()),
            end_retry: Duration::from_millis(20),
            ..VoiceConfig::default()
        };
        tune(&mut config);
        let credentials = VoiceCredentials::new().await;
        let service = credentials.service.clone();
        let voice = VoiceService::new(config, Some(service.clone()));
        let server = spawn_test_server_with(TestServerOptions {
            auth_secret: Some(SECRET.into()),
            voice: VoiceServices(Some((Arc::new(voice), service))),
            personal_worker: personal,
            ..TestServerOptions::default()
        })
        .await;
        Self {
            openai,
            server,
            credentials,
            front,
        }
    }

    pub async fn with_key() -> Self {
        let harness = Self::new().await;
        harness.set_key().await;
        harness
    }

    pub async fn set_key(&self) {
        self.set_key_for("api.openai.com").await;
    }

    /// Asks for the voice key and approves it, as the Mac app does.
    pub async fn set_key_for(&self, host: &str) {
        let ask = json!({ "change": create_voice_key(host) });
        let (_, asked) = self.credentials_call("/requests", &ask).await;
        let id = asked["data"]["id"].as_str().unwrap();
        let approval = self.credentials.approval(id, Some(KEY));
        let approve = format!("/requests/{id}/approve");
        let (status, body) = self.credentials_call(&approve, &approval).await;
        assert_eq!(status, 200, "{body}");
    }

    pub async fn credentials_call(&self, at: &str, body: &Value) -> (u16, Value) {
        let url = self.server.http_url(&format!("/api/credentials{at}"));
        let request = reqwest::Client::new().post(url).json(body);
        let response = request.send().await.unwrap();
        (response.status().as_u16(), response.json().await.unwrap())
    }

    pub async fn mock(&self, verb: &str, at: &str, reply: ResponseTemplate) {
        Mock::given(method(verb))
            .and(path(at))
            .respond_with(reply)
            .mount(&self.openai)
            .await;
    }

    /// The first answer at `at`; mocks added later give the ones after it.
    pub async fn mock_once(&self, at: &str, reply: ResponseTemplate) {
        Mock::given(method("POST"))
            .and(path(at))
            .respond_with(reply)
            .up_to_n_times(1)
            .mount(&self.openai)
            .await;
    }

    pub fn data_dir(&self) -> &std::path::Path {
        self.server.data_dir.path()
    }

    /// As the desktop app calls: with the token derived from the auth secret.
    pub fn request(&self, verb: Method, at: &str) -> RequestBuilder {
        reqwest::Client::new()
            .request(verb, self.server.http_url(&format!("/api/voice{at}")))
            .bearer_auth(local_voice_token(SECRET).unwrap())
    }

    pub async fn call(&self, verb: Method, at: &str, body: Option<Value>) -> (u16, Value) {
        let mut request = self.request(verb, at);
        if let Some(body) = body {
            request = request.json(&body);
        }
        let response = request.send().await.unwrap();
        (response.status().as_u16(), response.json().await.unwrap())
    }

    pub async fn start(&self) -> (u16, Value) {
        self.call(Method::POST, "/live", Some(json!({ "sdp": OFFER })))
            .await
    }

    /// `(path, body)` of every request the stand-in received.
    pub async fn sent(&self) -> Vec<(String, Vec<u8>)> {
        self.front.seen()
    }

    /// How the stand-in answers a sideband from now on.
    pub fn on_end(&self, ending: Ending) {
        self.front.set_ending(ending);
    }

    pub async fn active(&self) -> Value {
        let (_, status) = self.call(Method::GET, "/status", None).await;
        status["data"]["activeSessionId"].clone()
    }

    pub async fn wait_for_active(&self, expected: Value) {
        let reached = mainframe_runtime::test_support::poll_until(
            Duration::from_secs(5),
            Duration::from_millis(10),
            async || self.active().await == expected,
        )
        .await;
        assert!(reached.is_ok(), "activeSessionId never became {expected}");
    }

    /// Until the daemon answers a client that this session is gone.
    pub async fn wait_until_unknown(&self, session: &str) {
        let at = format!("/live/{session}");
        let gone = mainframe_runtime::test_support::poll_until(
            Duration::from_secs(5),
            Duration::from_millis(10),
            async || self.call(Method::DELETE, &at, None).await.0 == 404,
        )
        .await;
        assert!(gone.is_ok(), "{session} is still known");
    }

    pub async fn wait_for(&self, at: &str) {
        let arrived = mainframe_runtime::test_support::poll_until(
            Duration::from_secs(5),
            Duration::from_millis(10),
            async || self.sent().await.iter().any(|(path, _)| path == at),
        )
        .await;
        assert!(arrived.is_ok(), "OpenAI stand-in never received {at}");
    }
}

pub fn recording(audio: &str) -> Value {
    json!({ "audio": audio, "mediaType": "audio/webm;codecs=opus", "durationMs": 1500 })
}
