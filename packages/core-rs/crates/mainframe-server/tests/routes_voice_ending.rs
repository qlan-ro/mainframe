//! `/api/voice/live`: a paid session is ended, or the daemon keeps trying.

use std::time::{Duration, Instant};

use reqwest::Method;
use serde_json::{Value, json};

use crate::support::voice::{Ending, OFFER, VoiceHarness, created};

const LIVE: &str = "/v1/live/sessions";

#[tokio::test]
async fn a_new_session_does_not_wait_for_the_one_it_replaces() {
    let voice = VoiceHarness::with_key().await;
    voice.mock_once(LIVE, created("live_1")).await;
    voice.mock("POST", LIVE, created("live_2")).await;
    voice.start().await;
    // The real service was seen to take six seconds to end a closing session.
    voice.on_end(Ending::Silent);
    let (status, _) = tokio::time::timeout(Duration::from_secs(3), voice.start())
        .await
        .expect("the new session waited for the old one to end");
    assert_eq!(status, 200);
    voice.wait_for("/v1/live/sessions/live_1/attach").await;
    assert_eq!(voice.active().await, "live_2");
}

#[tokio::test]
async fn a_late_end_of_a_replaced_session_leaves_its_successor_running() {
    let voice = VoiceHarness::with_key().await;
    voice.mock_once(LIVE, created("live_1")).await;
    voice.mock("POST", LIVE, created("live_2")).await;
    voice.start().await;
    voice.start().await;
    voice.wait_until_unknown("live_1").await;
    assert_eq!(voice.active().await, "live_2");
}

#[tokio::test]
async fn a_session_ends_on_request_at_the_limit_and_with_its_key() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    voice.start().await;
    let (code, _) = voice.call(Method::DELETE, "/live/live_1", None).await;
    assert_eq!(code, 200);
    voice.start().await;
    let (code, _) = voice.call(Method::DELETE, "/key", None).await;
    assert_eq!(code, 200);
    let (_, status) = voice.call(Method::GET, "/status", None).await;
    assert_eq!(status["data"]["activeSessionId"], Value::Null);
    assert_eq!(status["data"]["hasKey"], false);

    let short = VoiceHarness::with(|config| {
        config.live_limit = Duration::from_millis(50);
        config.limit_grace = Duration::from_millis(400);
    })
    .await;
    short.set_key().await;
    short.mock("POST", LIVE, created("live_9")).await;
    let asked = Instant::now();
    short.start().await;
    let (_, status) = short.call(Method::GET, "/status", None).await;
    assert_eq!(status["data"]["liveLimitMs"], 50);
    short.wait_for("/v1/live/sessions/live_9/attach").await;
    assert!(
        asked.elapsed() >= Duration::from_millis(450),
        "the daemon ended it before a client that keeps the limit could"
    );
    short.wait_for_active(Value::Null).await;
}

#[tokio::test]
async fn a_running_session_ends_with_the_daemon() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    voice.start().await;
    voice.server.ctx.stop_work().await;
    assert_eq!(voice.active().await, Value::Null);
}

#[tokio::test]
async fn the_daemon_ends_a_reconnected_session_while_the_replaced_one_stays_silent() {
    let voice = VoiceHarness::with_key().await;
    voice.mock_once(LIVE, created("live_1")).await;
    voice.mock("POST", LIVE, created("live_2")).await;
    voice.start().await;
    voice.on_end(Ending::Silent);
    voice.start().await;
    tokio::select! {
        () = voice.server.ctx.stop_work() => panic!("nothing asked live_2 to end"),
        () = voice.wait_for("/v1/live/sessions/live_2/attach") => {}
    }
}

#[tokio::test]
async fn a_session_is_kept_until_its_end_is_confirmed() {
    for (ending, code) in [
        (Ending::Refused, "voice_provider_unavailable"),
        (Ending::Dropped, "voice_provider_unavailable"),
        (Ending::Silent, "voice_provider_timeout"),
    ] {
        let voice =
            VoiceHarness::with(|config| config.end_timeout = Duration::from_millis(100)).await;
        voice.set_key().await;
        voice.mock("POST", LIVE, created("live_1")).await;
        voice.start().await;
        voice.on_end(ending);
        let (_, body) = voice.call(Method::DELETE, "/live/live_1", None).await;
        assert_eq!(body["code"], code, "{ending:?}");
        assert_eq!(voice.active().await, "live_1", "{ending:?}");
        // Nobody asks again: the daemon does, and with the key it started with.
        voice.call(Method::DELETE, "/key", None).await;
        voice.on_end(Ending::Confirmed);
        voice.wait_for_active(Value::Null).await;
    }
}

#[tokio::test]
async fn a_session_the_provider_no_longer_knows_has_ended() {
    let voice = VoiceHarness::with_key().await;
    voice.mock("POST", LIVE, created("live_1")).await;
    voice.start().await;
    voice.on_end(Ending::Unknown);
    let (code, _) = voice.call(Method::DELETE, "/live/live_1", None).await;
    assert_eq!((code, voice.active().await), (200, Value::Null));
}

#[tokio::test]
async fn a_session_whose_caller_hung_up_while_it_started_is_known() {
    let voice = VoiceHarness::with_key().await;
    let slow = created("live_1").set_delay(Duration::from_millis(300));
    voice.mock("POST", LIVE, slow).await;
    let gone = voice
        .request(Method::POST, "/live")
        .json(&json!({ "sdp": OFFER }))
        .timeout(Duration::from_millis(100))
        .send()
        .await;
    assert!(gone.is_err());
    voice.wait_for_active(json!("live_1")).await;
}
