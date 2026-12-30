//! The daemon's `GitHubIssues` adapter over the automations engine's own
//! client + credential store. Every case matters: a credential connected
//! after construction must resolve without rebuilding the port, and a missing
//! credential must fail with a readable reason rather than reaching the network
//! with an empty token.

use std::sync::{Arc, Mutex};

use mainframe_automations::credentials::{
    CredentialError, CredentialStore, Credentials, FileCredentialStore, RefreshingCredentialStore,
};
use mainframe_automations::testkit::FakeClock;
use mainframe_github::device::GithubDeviceFlow;
use mainframe_plugins::{
    CreateIssue, GitHubIssues, GitHubPortError, IssuePatch, IssueState, RepoRef,
};
use mainframe_types::BoxFuture;
use wiremock::matchers::{header, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::github_issues_port::DaemonGitHubIssuesPort;

/// An in-memory `CredentialStore` whose contents can change after
/// construction — the seam that proves the port re-reads on every call.
#[derive(Default)]
struct MutableCredentialStore {
    tokens: Mutex<Option<String>>,
}

impl MutableCredentialStore {
    fn set(&self, token: &str) {
        *self.tokens.lock().unwrap() = Some(token.to_string());
    }
}

impl CredentialStore for MutableCredentialStore {
    fn get<'a>(
        &'a self,
        _label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>> {
        let token = self.tokens.lock().unwrap().clone();
        Box::pin(async move { Ok(token.map(Credentials::token)) })
    }
    fn set<'a>(
        &'a self,
        _label: &'a str,
        _creds: Credentials,
    ) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async { Ok(()) })
    }
    fn renew<'a>(
        &'a self,
        _label: &'a str,
        _previous: &'a Credentials,
        _creds: Credentials,
    ) -> BoxFuture<'a, Result<bool, CredentialError>> {
        Box::pin(async { Ok(true) })
    }
    fn delete<'a>(&'a self, _label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async { Ok(()) })
    }
    fn labels(&self) -> BoxFuture<'_, Vec<String>> {
        Box::pin(async { Vec::new() })
    }
}

fn refreshing(store: Arc<dyn CredentialStore>) -> Arc<RefreshingCredentialStore> {
    let clock = Arc::new(FakeClock::default());
    Arc::new(RefreshingCredentialStore::new(store, clock))
}

fn repo() -> RepoRef {
    RepoRef {
        owner: "qlan".to_string(),
        repo: "mainframe".to_string(),
    }
}

fn issue_json(number: u64) -> serde_json::Value {
    serde_json::json!({
        "number": number, "title": "t", "body": "b", "labels": [],
        "state": "open", "html_url": "https://github.com/qlan/mainframe/issues/1",
        "updated_at": "2026-01-01T00:00:00Z",
    })
}

#[tokio::test]
async fn missing_credential_fails_without_reaching_the_network() {
    let store = Arc::new(MutableCredentialStore::default());
    let port = DaemonGitHubIssuesPort::with_base_url("http://127.0.0.1:0", refreshing(store))
        .expect("the test port must build");

    let err = port.get_issue(&repo(), 1, "github").await.unwrap_err();

    assert_eq!(
        err.to_string(),
        "authentication failed: No GitHub credential is stored for 'github'. \
         Link the repository again to connect one."
    );
}

#[tokio::test]
async fn a_credential_connected_after_construction_resolves_on_the_next_call() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/qlan/mainframe/issues/1"))
        .and(header("authorization", "Bearer ghp_late"))
        .respond_with(ResponseTemplate::new(200).set_body_json(issue_json(1)))
        .mount(&server)
        .await;

    let store = Arc::new(MutableCredentialStore::default());
    let port = DaemonGitHubIssuesPort::with_base_url(server.uri(), refreshing(store.clone()))
        .expect("the test port must build");

    assert!(port.get_issue(&repo(), 1, "github").await.is_err());

    store.set("ghp_late");
    let issue = port.get_issue(&repo(), 1, "github").await.unwrap();
    assert_eq!(issue.number, 1);
    assert_eq!(issue.state, IssueState::Open);
}

#[tokio::test]
async fn an_expired_token_is_refreshed_before_it_is_sent() {
    let server = MockServer::start().await;
    let fresh = serde_json::json!({
        "access_token": "ghu_fresh", "refresh_token": "ghr_fresh", "expires_in": 28800
    });
    Mock::given(method("POST"))
        .and(path("/token"))
        .respond_with(ResponseTemplate::new(200).set_body_json(fresh))
        .mount(&server)
        .await;
    Mock::given(method("GET"))
        .and(path("/repos/qlan/mainframe/issues/1"))
        .and(header("authorization", "Bearer ghu_fresh"))
        .respond_with(ResponseTemplate::new(200).set_body_json(issue_json(1)))
        .mount(&server)
        .await;

    let dir = tempfile::tempdir().unwrap();
    let store = FileCredentialStore::load(dir.path().join("credentials.json")).await;
    let expired = Credentials {
        refresh_token: Some("ghr_old".into()),
        expires_at: Some(0),
        ..Credentials::token("ghu_old".into())
    };
    store.set("github", expired).await.unwrap();
    let token_url = format!("{}/token", server.uri());
    let github = GithubDeviceFlow::with_urls("http://unused", token_url, "test-client");
    let clock = Arc::new(FakeClock::default());
    let store = RefreshingCredentialStore::with_github(Arc::new(store), clock, github);
    let port = DaemonGitHubIssuesPort::with_base_url(server.uri(), Arc::new(store)).unwrap();

    let issue = port.get_issue(&repo(), 1, "github").await.unwrap();
    assert_eq!(issue.number, 1);
}

#[tokio::test]
async fn not_found_maps_to_the_plugins_crate_error_variant() {
    let server = MockServer::start().await;
    Mock::given(method("GET"))
        .and(path("/repos/qlan/mainframe/issues/9"))
        .respond_with(ResponseTemplate::new(404))
        .mount(&server)
        .await;

    let store = Arc::new(MutableCredentialStore::default());
    store.set("tok");
    let port = DaemonGitHubIssuesPort::with_base_url(server.uri(), refreshing(store))
        .expect("the test port must build");

    let err = port.get_issue(&repo(), 9, "github").await.unwrap_err();
    assert!(matches!(err, GitHubPortError::NotFound));
}

#[tokio::test]
async fn create_and_update_round_trip_through_the_mirrored_dtos() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/repos/qlan/mainframe/issues"))
        .respond_with(ResponseTemplate::new(200).set_body_json(issue_json(5)))
        .mount(&server)
        .await;
    Mock::given(method("PATCH"))
        .and(path("/repos/qlan/mainframe/issues/5"))
        .respond_with(ResponseTemplate::new(200).set_body_json(issue_json(5)))
        .mount(&server)
        .await;

    let store = Arc::new(MutableCredentialStore::default());
    store.set("tok");
    let port = DaemonGitHubIssuesPort::with_base_url(server.uri(), refreshing(store))
        .expect("the test port must build");

    let created = port
        .create_issue(
            &repo(),
            CreateIssue {
                title: "t".to_string(),
                body: "b".to_string(),
                labels: vec![],
            },
            "github",
        )
        .await
        .unwrap();
    assert_eq!(created.number, 5);

    let updated = port
        .update_issue(
            &repo(),
            5,
            IssuePatch {
                title: Some("new title".to_string()),
                ..Default::default()
            },
            "github",
        )
        .await
        .unwrap();
    assert_eq!(updated.number, 5);
}
