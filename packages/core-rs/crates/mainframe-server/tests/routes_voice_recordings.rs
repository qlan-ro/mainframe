//! `/api/voice/transcriptions`: what is accepted and what reaches OpenAI.

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use reqwest::Method;
use serde_json::json;
use wiremock::ResponseTemplate;

use crate::support::voice::{VoiceHarness, recording};

const TRANSCRIPTIONS: &str = "/v1/audio/transcriptions";

#[tokio::test]
async fn transcription_sends_the_recording_and_returns_its_text() {
    let voice = VoiceHarness::with_key().await;
    let reply = ResponseTemplate::new(200).set_body_json(json!({ "text": " fix the test \n" }));
    voice.mock("POST", TRANSCRIPTIONS, reply).await;
    let audio = STANDARD.encode(b"AUDIO-BYTES");
    let (status, body) = voice
        .call(Method::POST, "/transcriptions", Some(recording(&audio)))
        .await;
    assert_eq!(
        (status, &body["data"]),
        (200, &json!({ "text": "fix the test" }))
    );

    let form = String::from_utf8(voice.sent().await[0].1.clone()).unwrap();
    assert!(form.contains("name=\"model\"\r\n\r\ngpt-transcribe\r\n"));
    assert!(form.contains(
        "filename=\"recording.webm\"\r\nContent-Type: audio/webm\r\n\r\nAUDIO-BYTES\r\n--"
    ));
}

#[tokio::test]
async fn recordings_are_limited_in_size_length_and_format() {
    let voice = VoiceHarness::with_key().await;
    let audio = STANDARD.encode(b"x");
    let too_big = "A".repeat(21 * 1024 * 1024);
    let cases = [
        (recording(&too_big), 413, "voice_recording_too_large"),
        (
            json!({ "audio": audio, "mediaType": "audio/webm", "durationMs": 600_001 }),
            413,
            "voice_recording_too_long",
        ),
        (
            json!({ "audio": audio, "mediaType": "text/html", "durationMs": 10 }),
            415,
            "voice_unsupported_audio",
        ),
        (recording(""), 400, "voice_invalid_request"),
        (recording("not base64!"), 400, "voice_invalid_request"),
    ];
    for (body, status, code) in cases {
        let (got, body) = voice
            .call(Method::POST, "/transcriptions", Some(body))
            .await;
        assert_eq!((got, &body["code"]), (status, &json!(code)));
    }
    assert!(voice.sent().await.is_empty());
}

#[tokio::test]
async fn a_recording_openai_cannot_read_is_named_as_such() {
    let cases = [
        (
            400,
            json!({ "code": "invalid_value", "param": "file" }),
            "voice_unsupported_audio",
        ),
        (
            400,
            json!({ "code": "unsupported_format", "param": "messages" }),
            "voice_unsupported_audio",
        ),
        (
            404,
            json!({ "code": "model_not_found", "param": null }),
            "voice_model_unavailable",
        ),
        (
            400,
            json!({ "code": "invalid_value", "param": "language" }),
            "voice_provider_refused",
        ),
    ];
    let audio = STANDARD.encode(b"x");
    for (status, mut error, code) in cases {
        let voice = VoiceHarness::with_key().await;
        error["type"] = json!("invalid_request_error");
        let reply = ResponseTemplate::new(status).set_body_json(json!({ "error": error }));
        voice.mock("POST", TRANSCRIPTIONS, reply).await;
        let (_, body) = voice
            .call(Method::POST, "/transcriptions", Some(recording(&audio)))
            .await;
        assert_eq!(body["code"], code, "{error}");
    }
}
