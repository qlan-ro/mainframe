//! `RefreshingCredentialStore` against a fake token endpoint: when it refreshes, that concurrent
//! readers share one refresh, and what a failed refresh says.

use std::sync::Arc;

use chrono::DateTime;
use mainframe_github::device::GithubDeviceFlow;
use tempfile::{TempDir, tempdir};
use wiremock::matchers::{body_string_contains, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use crate::credentials::{CredentialKind, CredentialStore, Credentials, FileCredentialStore};
use crate::testkit::FakeClock;

use super::RefreshingCredentialStore;

const NOW_MS: i64 = 1_700_000_000_000;
const SKEW_MS: i64 = 5 * 60 * 1000;

fn github_creds(refresh_token: Option<&str>, expires_at: Option<i64>) -> Credentials {
    Credentials {
        kind: CredentialKind::Token,
        token: "stale".to_string(),
        extra: None,
        refresh_token: refresh_token.map(str::to_string),
        expires_at,
    }
}

/// A store holding `creds` under `github`, refreshing against `server`.
async fn store_with(
    creds: Option<Credentials>,
    server: &MockServer,
) -> (
    Arc<RefreshingCredentialStore>,
    Arc<FileCredentialStore>,
    TempDir,
) {
    let dir = tempdir().unwrap();
    let inner = Arc::new(FileCredentialStore::load(dir.path().join("creds.json")).await);
    if let Some(creds) = creds {
        inner.set("github", creds).await.unwrap();
    }
    let now = DateTime::from_timestamp_millis(NOW_MS).unwrap();
    let github = GithubDeviceFlow::with_urls(
        "http://unused",
        format!("{}/token", server.uri()),
        "test-client",
    );
    let store = RefreshingCredentialStore::with_github(
        inner.clone(),
        Arc::new(FakeClock(now.fixed_offset())),
        github,
    );
    (Arc::new(store), inner, dir)
}

/// GitHub kills the old refresh token once a new one is issued, so a second refresh from a
/// concurrent reader would log the user out.
#[tokio::test]
async fn concurrent_reads_at_the_expiry_window_share_one_persisted_refresh() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(path("/token"))
        .and(body_string_contains("client_id=test-client"))
        .and(body_string_contains("grant_type=refresh_token"))
        .and(body_string_contains("refresh_token=old-refresh"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "access_token": "ghu_fresh", "refresh_token": "ghr_fresh", "expires_in": 28800
        })))
        .expect(1)
        .mount(&server)
        .await;
    let expiring = github_creds(Some("old-refresh"), Some(NOW_MS + SKEW_MS));
    let (store, inner, _dir) = store_with(Some(expiring), &server).await;

    let readers: Vec<_> = (0..5)
        .map(|_| {
            let store = store.clone();
            tokio::spawn(async move { store.get("github").await.unwrap() })
        })
        .collect();

    let fresh = Some(Credentials {
        token: "ghu_fresh".to_string(),
        ..github_creds(Some("ghr_fresh"), Some(NOW_MS + 28_800_000))
    });
    for reader in readers {
        assert_eq!(reader.await.unwrap(), fresh);
    }
    assert_eq!(
        inner.get("github").await.unwrap(),
        fresh,
        "the rotated token must be persisted"
    );
}

/// The old refresh token is dead once GitHub answers, so a cancelled step must not lose the new one.
#[tokio::test]
async fn a_refresh_outlives_the_caller_that_started_it() {
    let server = MockServer::start().await;
    let slow = ResponseTemplate::new(200)
        .set_delay(std::time::Duration::from_millis(50))
        .set_body_json(serde_json::json!({
            "access_token": "ghu_fresh", "refresh_token": "ghr_fresh", "expires_in": 28800
        }));
    let token = Mock::given(method("POST")).respond_with(slow).expect(1);
    token.mount(&server).await;
    let expiring = github_creds(Some("old-refresh"), Some(NOW_MS));
    let (store, inner, _dir) = store_with(Some(expiring), &server).await;

    let caller = tokio::spawn({
        let store = store.clone();
        async move { store.get("github").await }
    });
    while server.received_requests().await.unwrap().is_empty() {
        tokio::task::yield_now().await;
    }
    caller.abort();

    // The refresh holds the label until the new token is stored.
    let after = store.get("github").await.unwrap().unwrap();
    assert_eq!(after.token, "ghu_fresh");
    assert_eq!(inner.get("github").await.unwrap(), Some(after));
}

#[tokio::test]
async fn credentials_that_need_no_refresh_never_call_the_token_endpoint() {
    // Nothing is mounted, so a refresh attempt fails the read.
    let server = MockServer::start().await;
    for (name, creds) in [
        ("a pasted PAT", Some(github_creds(None, None))),
        (
            "an expiry just outside the window",
            Some(github_creds(
                Some("old-refresh"),
                Some(NOW_MS + SKEW_MS + 1),
            )),
        ),
        ("an unknown label", None),
    ] {
        let (store, _inner, _dir) = store_with(creds.clone(), &server).await;
        assert_eq!(store.get("github").await.unwrap(), creds, "{name}");
    }
}

#[tokio::test]
async fn a_rejected_refresh_names_the_credential_and_how_to_fix_it() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "error": "bad_refresh_token",
            "error_description": "The refresh token passed is incorrect or expired."
        })))
        .mount(&server)
        .await;
    let expiring = github_creds(Some("old-refresh"), Some(NOW_MS));
    let (store, _inner, _dir) = store_with(Some(expiring), &server).await;

    assert_eq!(
        store.get("github").await.unwrap_err().to_string(),
        "credential 'github' expired and refresh failed: The refresh token passed is incorrect or \
         expired. — reconnect GitHub in Settings"
    );
}

#[tokio::test]
async fn a_token_deleted_or_replaced_during_its_refresh_stays_that_way() {
    for replacement in [None, Some(github_creds(None, None))] {
        let server = MockServer::start().await;
        let reply = ResponseTemplate::new(200)
            .set_delay(std::time::Duration::from_millis(200))
            .set_body_json(serde_json::json!({
                "access_token": "ghu_fresh", "refresh_token": "ghr_fresh", "expires_in": 28800
            }));
        let asked = Arc::new(tokio::sync::Notify::new());
        let refreshing = Arc::clone(&asked);
        let respond = move |_: &wiremock::Request| {
            refreshing.notify_one();
            reply.clone()
        };
        Mock::given(method("POST"))
            .respond_with(respond)
            .mount(&server)
            .await;
        let expiring = github_creds(Some("old-refresh"), Some(NOW_MS));
        let (store, inner, _dir) = store_with(Some(expiring), &server).await;

        let change = async {
            asked.notified().await;
            inner.delete("github").await.unwrap();
            if let Some(creds) = replacement.clone() {
                inner.set("github", creds).await.unwrap();
            }
        };
        let (read, ()) = tokio::join!(store.get("github"), change);
        assert_eq!(read.unwrap(), replacement);
        assert_eq!(inner.get("github").await.unwrap(), replacement);
    }
}
