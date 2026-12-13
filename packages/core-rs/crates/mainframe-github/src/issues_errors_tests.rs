//! How GitHubIssuesClient maps failures to `GitHubError`. The todos sync
//! treats `NotFound`, `Moved`, `Request` and `UnexpectedResponse` as per-pair
//! failures and stops the run on everything else.

use std::time::Duration;
use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::tests::{client, issue_json, repo};
use super::{CreateIssue, GitHubError, GitHubIssuesClient};

#[tokio::test]
async fn requests_carry_a_user_agent() {
    // The live API answers 403 "Request forbidden by administrative rules" to a
    // request without one; reqwest sends none by default, so only a header
    // assertion catches the regression before it reaches GitHub.
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/qlan/mainframe/issues/5"))
        .and(header("user-agent", "mainframe"))
        .respond_with(ResponseTemplate::new(200).set_body_json(issue_json(5, "t", "open")))
        .expect(1)
        .mount(&server)
        .await;

    client(server.uri())
        .get_issue(&repo(), 5, "tok")
        .await
        .unwrap();
}

/// Mounts a single `GET issues/1` response and returns the error `get_issue` produces.
pub(super) async fn get_issue_error(response: ResponseTemplate, token: &str) -> GitHubError {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/qlan/mainframe/issues/1"))
        .respond_with(response)
        .mount(&server)
        .await;
    client(server.uri())
        .get_issue(&repo(), 1, token)
        .await
        .unwrap_err()
}

/// A 410 on one issue means it was deleted; on the collection, that Issues is off.
#[tokio::test]
async fn gone_is_not_found_only_for_a_single_issue() {
    for (status, body) in [(404, "Not Found"), (410, "This issue was deleted")] {
        let response = ResponseTemplate::new(status).set_body_string(body);
        let err = get_issue_error(response, "tok").await;
        assert_eq!(err, GitHubError::NotFound, "{status}");
    }
    let server = MockServer::start().await;
    let disabled = ResponseTemplate::new(410).set_body_string("Issues are disabled for this repo");
    Mock::given(method("POST"))
        .respond_with(disabled)
        .mount(&server)
        .await;
    let input = CreateIssue::default();
    let err = client(server.uri())
        .create_issue(&repo(), input, "tok")
        .await;
    let message = "Issues are disabled for this repo".to_string();
    assert_eq!(
        err,
        Err(GitHubError::Request {
            status: 410,
            message
        })
    );
}

#[tokio::test]
async fn a_redirect_is_not_followed() {
    let err = get_issue_error(
        ResponseTemplate::new(301)
            .insert_header("Location", "https://api.github.com/repositories/1/issues/1"),
        "tok",
    )
    .await;
    assert_eq!(err, GitHubError::Moved);
}

#[tokio::test]
async fn unauthorized_maps_to_auth() {
    let err = get_issue_error(
        ResponseTemplate::new(401).set_body_string("Bad credentials"),
        "tok",
    )
    .await;
    assert!(matches!(err, GitHubError::Auth(_)));
}

#[tokio::test]
async fn a_stalled_response_times_out_as_a_network_error() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/qlan/mainframe/issues/1"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(issue_json(1, "t", "open"))
                .set_delay(Duration::from_secs(5)),
        )
        .mount(&server)
        .await;

    let err = GitHubIssuesClient::with_base_url(server.uri())
        .unwrap()
        .with_timeout(Duration::from_millis(100))
        .get_issue(&repo(), 1, "tok")
        .await
        .unwrap_err();

    assert!(matches!(err, GitHubError::Network(_)), "{err:?}");
}

#[tokio::test]
async fn a_network_failure_maps_to_network() {
    let err = client("http://127.0.0.1:1")
        .get_issue(&repo(), 1, "tok")
        .await
        .unwrap_err();
    assert!(matches!(err, GitHubError::Network(_)));
}

#[tokio::test]
async fn no_error_ever_carries_the_bearer_token() {
    let err = get_issue_error(
        ResponseTemplate::new(401).set_body_string("Bad credentials"),
        "super-secret-token",
    )
    .await;
    assert!(!format!("{err}").contains("super-secret-token"));
    assert!(!format!("{err:?}").contains("super-secret-token"));
}

#[tokio::test]
async fn pagination_refuses_a_link_to_another_origin() {
    // The bearer token goes with every page request, so a `Link` header that
    // names another host must stop the listing rather than be followed.
    let api = MockServer::start().await;
    let elsewhere = MockServer::start().await;
    Mock::given(method("GET"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!([])))
        .expect(0)
        .mount(&elsewhere)
        .await;
    Mock::given(method("GET"))
        .and(path("/repos/qlan/mainframe/issues"))
        .respond_with(
            ResponseTemplate::new(200)
                .set_body_json(serde_json::json!([issue_json(1, "one", "open")]))
                .insert_header(
                    "Link",
                    format!(
                        "<{}/repos/qlan/mainframe/issues?page=2>; rel=\"next\"",
                        elsewhere.uri()
                    )
                    .as_str(),
                ),
        )
        .mount(&api)
        .await;

    let err = client(api.uri())
        .list_open_issues(&repo(), "tok")
        .await
        .unwrap_err();

    assert!(matches!(err, GitHubError::UnexpectedResponse(_)), "{err:?}");
}

#[tokio::test]
async fn a_body_that_does_not_decode_is_an_unexpected_response() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/qlan/mainframe/issues/5"))
        .respond_with(ResponseTemplate::new(200).set_body_string("<html>maintenance</html>"))
        .mount(&server)
        .await;

    let err = client(server.uri())
        .get_issue(&repo(), 5, "tok")
        .await
        .unwrap_err();

    assert!(matches!(err, GitHubError::UnexpectedResponse(_)), "{err:?}");
}

#[test]
fn an_invalid_base_url_is_rejected_at_construction() {
    let err = GitHubIssuesClient::with_base_url("not a url")
        .err()
        .unwrap();
    assert!(matches!(err, GitHubError::Unavailable(_)), "{err:?}");
}
