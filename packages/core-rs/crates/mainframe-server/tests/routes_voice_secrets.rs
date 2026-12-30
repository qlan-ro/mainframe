//! Where the voice key and recordings must never show up: logs, files, the
//! daemon's environment. Its own target, because it installs a log subscriber
//! and reads the process environment.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

#[expect(
    dead_code,
    reason = "This standalone target uses a subset of the shared helpers"
)]
mod support;

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use reqwest::Method;
use serde_json::json;
use support::voice::{Ending, KEY, VoiceHarness, created, recording};
use wiremock::ResponseTemplate;

const LIVE: &str = "/v1/live/sessions";
const TRANSCRIPTIONS: &str = "/v1/audio/transcriptions";
const AUDIO: &[u8] = b"RECORDED-AUDIO-MARKER";

static LOG: Mutex<Vec<u8>> = Mutex::new(Vec::new());

struct Capture;

impl io::Write for Capture {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        LOG.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

fn files_under(dir: &Path) -> Vec<PathBuf> {
    let entries = std::fs::read_dir(dir).unwrap().map(|e| e.unwrap().path());
    entries
        .flat_map(|path| {
            if path.is_dir() {
                files_under(&path)
            } else {
                vec![path]
            }
        })
        .collect()
}

fn assert_absent(place: &str, haystack: &[u8]) {
    let encoded = STANDARD.encode(AUDIO);
    for secret in [KEY.as_bytes(), AUDIO, encoded.as_bytes()] {
        let found = haystack.windows(secret.len()).any(|part| part == secret);
        assert!(!found, "{} in {place}", String::from_utf8_lossy(secret));
    }
}

/// Drives a success, a provider failure, a malformed request and a caller who
/// hangs up mid-transcription.
async fn exercise(voice: &VoiceHarness) {
    let audio = STANDARD.encode(AUDIO);
    let body = || Some(recording(&audio));
    let echo = json!({ "error": { "message": format!("bad key {KEY}") } });
    let failed = ResponseTemplate::new(500).set_body_json(echo);
    voice.mock("POST", LIVE, created("live_1")).await;
    voice.on_end(Ending::Refused);
    voice.start().await;
    voice.call(Method::DELETE, "/live/live_1", None).await;

    voice.mock("POST", TRANSCRIPTIONS, failed).await;
    voice.call(Method::POST, "/transcriptions", body()).await;
    voice.openai.reset().await;
    let ok = ResponseTemplate::new(200).set_body_json(json!({ "text": "hi" }));
    voice.mock("POST", TRANSCRIPTIONS, ok.clone()).await;
    voice.call(Method::POST, "/transcriptions", body()).await;

    let malformed = json!({ "change": KEY, "value": { "extra": KEY } });
    let (status, reply) = voice.credentials_call("/requests", &malformed).await;
    assert_eq!(status, 400);
    assert_absent("an error", reply.to_string().as_bytes());

    voice.openai.reset().await;
    voice
        .mock(
            "POST",
            TRANSCRIPTIONS,
            ok.set_delay(Duration::from_secs(30)),
        )
        .await;
    let hung_up = voice
        .request(Method::POST, "/transcriptions")
        .json(&recording(&audio))
        .timeout(Duration::from_millis(200))
        .send()
        .await;
    assert!(hung_up.is_err());
}

#[tokio::test]
async fn the_key_is_only_in_the_keychain_and_a_recording_only_in_memory() {
    tracing_subscriber::fmt()
        .with_ansi(false)
        .with_writer(|| Capture)
        .with_max_level(tracing::Level::TRACE)
        .init();
    let voice = VoiceHarness::with_key().await;
    exercise(&voice).await;
    let (_, status) = voice.call(Method::GET, "/status", None).await;
    assert_eq!(status["data"]["hasKey"], true);
    assert_absent("the status", status.to_string().as_bytes());

    // An agent inherits the daemon's environment, so a child sees what it would.
    let child = std::process::Command::new("env").output().unwrap();
    assert_absent("a child's environment", &child.stdout);
    let credentials = files_under(voice.credentials.dir());
    for file in files_under(voice.data_dir()).into_iter().chain(credentials) {
        assert_absent(&file.display().to_string(), &std::fs::read(&file).unwrap());
    }
    // The test's own HTTP client logs its request bodies; only daemon lines count.
    let log = LOG.lock().unwrap().clone();
    let daemon: Vec<&[u8]> = log
        .split(|byte| *byte == b'\n')
        .filter(|line| String::from_utf8_lossy(line).contains("mainframe_"))
        .collect();
    assert!(!daemon.is_empty(), "the daemon logged nothing to check");
    assert_absent("the log", &daemon.join(&b'\n'));
}
