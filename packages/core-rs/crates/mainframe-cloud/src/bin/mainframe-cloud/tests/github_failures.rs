use super::fixture;
use crate::{github::Github, github_failure::reason, identity::Provider};
use axum::{Router, http::StatusCode, routing::any};
use reqwest::Client;
use std::{
    io::{self, Write},
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::net::TcpListener;

#[derive(Clone, Default)]
struct Log(Arc<Mutex<Vec<u8>>>);

impl Write for Log {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.0.lock().unwrap().write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// Runs all three calls against `base` and returns what the service would log at `info`.
async fn logged(base: &str) -> String {
    let log = Log::default();
    let writer = log.clone();
    let subscriber = tracing_subscriber::fmt()
        .with_ansi(false)
        .with_writer(move || writer.clone())
        .finish();
    let _guard = tracing::subscriber::set_default(subscriber);
    let github = Github::loopback(base, Duration::from_millis(300)).unwrap();
    let failures = [
        github.start().await.err().unwrap(),
        github.exchange("secret-code").await.unwrap_err(),
        github.profile("secret-token").await.unwrap_err(),
    ];
    for failure in failures {
        assert_eq!(failure.code, "identity_unavailable");
    }
    let bytes = log.0.lock().unwrap().clone();
    String::from_utf8(bytes).unwrap()
}

fn assert_each_call(log: &str, cause: &str) {
    assert_eq!(log.lines().count(), 3, "{log}");
    for (line, call) in log.lines().zip(["device_code", "access_token", "profile"]) {
        assert!(line.contains(&format!("call=\"{call}\" {cause}")), "{line}");
    }
    for private in ["secret", "http", "127.0.0.1", "/login", "/user"] {
        assert!(!log.contains(private), "{private} in {log}");
    }
}

async fn answering(status: StatusCode, body: &'static str) -> String {
    let router = Router::new().fallback(any(move || async move { (status, body) }));
    let (base, server) = fixture(router).await;
    let log = logged(&base).await;
    server.abort();
    log
}

#[tokio::test]
async fn a_failed_call_logs_its_cause_and_nothing_private() {
    let log = answering(StatusCode::BAD_GATEWAY, "secret").await;
    assert_each_call(&log, "reason=\"status\" status=502");
    let log = answering(StatusCode::OK, "secret").await;
    assert_each_call(&log, "reason=\"unreadable_answer\"");

    let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", silent.local_addr().unwrap());
    assert_each_call(&logged(&base).await, "reason=\"timeout\"");
    // Another test could take a port that this one gave back.
    let unused = "http://127.0.0.1:1";
    assert_each_call(&logged(unused).await, "reason=\"connect\"");
}

#[tokio::test]
async fn an_unknown_oauth_error_is_logged_without_its_text() {
    let log = answering(StatusCode::OK, r#"{"error":"secret"}"#).await;
    let exchange = log.lines().nth(1).unwrap();
    assert!(exchange.contains("call=\"access_token\" reason=\"unexpected_answer\""));
    assert!(!log.contains("secret"));
}

#[tokio::test]
async fn name_and_tls_errors_are_told_apart_from_connect_errors() {
    let (base, server) = fixture(Router::new()).await;
    let client = Client::builder().no_proxy().build().unwrap();
    for (url, expected) in [
        (base.replace("http:", "https:"), "tls"),
        ("https://github.invalid".to_owned(), "dns"),
    ] {
        let error = client.get(url).send().await.unwrap_err();
        assert_eq!(reason(&error), expected, "{error:?}");
    }
    server.abort();
}
