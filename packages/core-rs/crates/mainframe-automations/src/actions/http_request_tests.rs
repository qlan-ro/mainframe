//! `http.request` as a saved step sends it, where every param is text, and what its errors leave
//! out. Also `github.list_prs` over more than one page.

use std::time::Duration;

use serde_json::{Value, json};
use wiremock::matchers::{any, query_param};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::tokens::TokenValue;

use super::http_tests::{action, ctx};

async fn execute(id: &str, base: &str, params: Value) -> Result<Value, String> {
    let outcome = action(id, base).execute(&params, &ctx("/tmp")).await;
    outcome
        .map(|outputs| TokenValue::Record(outputs).to_json())
        .map_err(|error| error.0)
}

#[tokio::test]
async fn text_params_set_the_headers_the_timeout_and_the_body_type() {
    let server = MockServer::start().await;
    let json_type = Some("application/json");
    for (headers, timeout, body, content_type) in [
        (
            r#"{"X-Team": "qa"}"#,
            "5000",
            r#"{"title": "hi"}"#,
            json_type,
        ),
        ("", "", "[1, 2]", json_type),
        ("", " 5000 ", "plain words", None),
        ("", "", "42", None),
        (
            r#"{"content-type": "text/csv"}"#,
            "",
            "[1, 2]",
            Some("text/csv"),
        ),
    ] {
        server.reset().await;
        Mock::given(any())
            .respond_with(ResponseTemplate::new(200))
            .mount(&server)
            .await;
        let params = json!({
            "method": "POST", "url": server.uri(), "headers": headers, "timeoutMs": timeout,
            "body": body
        });
        execute("http.request", "", params).await.unwrap();

        let sent = server.received_requests().await.unwrap().remove(0);
        let header = |name: &str| sent.headers.get(name).map(|value| value.to_str().unwrap());
        assert_eq!(header("content-type"), content_type, "{body}");
        assert_eq!(sent.body, body.as_bytes(), "{body}");
        let team = headers.contains("X-Team").then_some("qa");
        assert_eq!(header("x-team"), team, "{body}");
    }
}

#[tokio::test]
async fn a_text_timeout_cuts_a_slow_answer_short() {
    let server = MockServer::start().await;
    let slow = ResponseTemplate::new(200).set_delay(Duration::from_secs(20));
    Mock::given(any()).respond_with(slow).mount(&server).await;
    let params = json!({"url": server.uri(), "timeoutMs": "100"});
    let error = execute("http.request", "", params).await.unwrap_err();
    assert!(error.starts_with("HTTP request to "), "{error}");
}

/// A step error is stored with the run and shown, and any part of a URL past its host can be a key.
#[tokio::test]
async fn a_failed_request_never_repeats_the_secrets_in_its_url() {
    let server = MockServer::start().await;
    let refused = ResponseTemplate::new(403);
    Mock::given(any())
        .respond_with(refused)
        .mount(&server)
        .await;
    let with_user = server.uri().replace("http://", "http://user:s3cret@");
    for url in [
        format!("{with_user}/hook/s3cret?key=s3cret#s3cret"),
        "http://user:s3cret@127.0.0.1:1/hook/s3cret?key=s3cret".to_string(),
        "https://user:s3cret@example.com:bad/hook/s3cret?key=s3cret".to_string(),
    ] {
        let error = execute("http.request", "", json!({"url": url})).await;
        let error = error.unwrap_err();
        assert!(!error.contains("s3cret"), "{error}");
        assert!(
            error.contains("http://127.0.0.1:") || error.contains("not a valid URL"),
            "{error}"
        );
    }
}

#[tokio::test]
async fn list_prs_reads_every_page() {
    let server = MockServer::start().await;
    let pr = |number: usize| json!({"html_url": "u", "title": "t", "number": number, "user": {"login": "me"}});
    for (page, numbers) in [("1", 0..100), ("2", 100..103)] {
        let items: Vec<Value> = numbers.map(pr).collect();
        Mock::given(query_param("page", page))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"items": items})))
            .expect(1)
            .mount(&server)
            .await;
    }

    let outputs = execute("github.list_prs", &server.uri(), json!({})).await;
    let outputs = outputs.unwrap();
    let prs = outputs["prs"].as_array().unwrap();
    assert_eq!(prs.len(), 103);
    assert_eq!(prs[102]["number"], json!(102.0));
}
