//! What an agent sees of an answer that repeats the credential.

use std::time::{Duration, Instant};

use axum::response::{IntoResponse as _, Response};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use mainframe_orchestration::ports::CredentialAuth;
use reqwest::header::HeaderName;

use super::test_support::{Got, Server, call};
use super::*;

const REMOVED: &str = "[credential removed]";

async fn answer(
    auth: CredentialAuth,
    value: &str,
    answer: impl Fn(&Got) -> Response + Send + Sync + 'static,
) -> CredentialAnswer {
    let server = Server::start(answer).await;
    let mut call = call("GET", "https://api.example.com/");
    call.auth = auth;
    let request = Outgoing::new(call).unwrap();
    let value = SecretValue::new(value.into());
    server.outbound().send(request, value).await.unwrap()
}

#[tokio::test]
async fn the_token_of_a_short_password_is_removed() {
    let basic = |username: Option<&str>| CredentialAuth::Basic {
        username: username.map(str::to_string),
    };
    for (username, value) in [(Some("u"), "1234"), (Some("u"), "ab"), (None, "u:ab")] {
        let body = answer(basic(username), value, |got| {
            got.headers["authorization"].clone().into_response()
        });
        let body = body.await.body.unwrap();
        assert_eq!(body, format!("Basic {REMOVED}"), "{value}");
    }
    let token = STANDARD.encode("u:1234");
    for encoded in [hex::encode(&token), STANDARD.encode(format!("<{token}>"))] {
        let body = answer(basic(Some("u")), "1234", move |_| {
            encoded.clone().into_response()
        });
        assert_eq!(body.await.body.as_deref(), Some(WITHHELD));
    }
}

#[tokio::test]
async fn what_hides_the_value_is_left_out_with_a_reason() {
    let value = "s3cret/9fK2x";
    let hidden = "s3cret\\\\\\/9fK2x";
    let answer = answer(CredentialAuth::Bearer, value, move |_| {
        let headers = [("x-echo", hidden), ("x-other", "stays")];
        (headers, format!("{hidden}{}", " ".repeat(40_000))).into_response()
    })
    .await;
    assert_eq!(answer.body.as_deref(), Some(WITHHELD));
    assert!(answer.body_truncated);
    assert_eq!(answer.headers["x-echo"], WITHHELD);
    assert_eq!(answer.headers["x-other"], "stays");
}

#[tokio::test]
async fn a_value_read_as_latin_1_is_removed() {
    let value = "contrase\u{f1}a-9fK2x";
    let answer = answer(CredentialAuth::Bearer, value, |_| {
        let bytewise: String = value.bytes().map(char::from).collect();
        let one_byte: Vec<u8> = value.chars().map(|c| c as u8).collect();
        let header = HeaderValue::from_bytes(&one_byte).unwrap();
        ([("x-echo", header)], bytewise).into_response()
    })
    .await;
    assert_eq!(answer.body.as_deref(), Some(REMOVED));
    assert_eq!(answer.headers["x-echo"], WITHHELD, "no UTF-8");
}

#[test]
fn a_header_too_long_to_be_shown_costs_no_time() {
    let mut headers = HeaderMap::new();
    let long = HeaderValue::from_bytes(&vec![b'x'; 20_000_000]).unwrap();
    headers.insert(HeaderName::from_static("x-long"), long);
    headers.insert(
        HeaderName::from_static("x-short"),
        HeaderValue::from_static("stays"),
    );
    let started = Instant::now();
    let shown = shown_headers(&headers, &Redactor::new(["sk-0123456789"], None));
    assert!(started.elapsed() < Duration::from_secs(1));
    assert_eq!(shown.into_keys().collect::<Vec<_>>(), ["x-short"]);
}

/// The test's runtime has one thread, so nothing else runs while it is held.
#[tokio::test]
async fn cleaning_a_long_answer_holds_up_nothing_else() {
    let value = "a".repeat(4_000);
    let body = "ab".repeat(40_000);
    let started = Instant::now();
    let answer = answer(CredentialAuth::Bearer, &value, move |_| {
        body.clone().into_response()
    });
    tokio::pin!(answer);
    let mut ticks = tokio::time::interval(Duration::from_millis(1));
    let (mut last, mut pause, mut done) = (Instant::now(), Duration::ZERO, false);
    while !done {
        done = tokio::select! {
            _ = &mut answer => true,
            _ = ticks.tick() => false,
        };
        pause = pause.max(last.elapsed());
        last = Instant::now();
    }
    let took = started.elapsed();
    assert!(pause < took / 2, "{pause:?} of {took:?}");
}
