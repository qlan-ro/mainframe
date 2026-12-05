//! Token refresh for GitHub-App-issued credentials. GitHub App user tokens
//! expire after 8h; a pasted PAT (or a plain OAuth App token) never carries
//! `expires_at` and is passed through untouched — see `mainframe_github::device`'s
//! module doc for why `client_id` alone is enough to refresh (device flow needs
//! no secret).
//!
//! A per-label lock is mandatory, not an optimization: GitHub invalidates
//! the old refresh token the moment a new one is issued, so two concurrent
//! refreshes for the same label (e.g. a `repeat` block with `concurrency`
//! running GitHub steps) would have the loser present an already-dead
//! refresh token and log the user out. Every `get()` for a label queues
//! behind the same lock and re-checks expiry after acquiring it, so a
//! stampede produces exactly one live refresh call.

use std::sync::Arc;

use mainframe_runtime::sync::KeyedMutex;
use serde::Deserialize;

use crate::ports::Clock;
use mainframe_github::device::{GITHUB_APP_CLIENT_ID, TOKEN_URL};

use super::{CredentialError, CredentialStore, Credentials};

/// Refresh once expiry is within 5 minutes — comfortably inside the 8h user
/// token lifetime, so a step never races the deadline mid-run.
const REFRESH_SKEW_MS: i64 = 5 * 60 * 1000;

pub struct RefreshingCredentialStore {
    inner: Arc<dyn CredentialStore>,
    clock: Arc<dyn Clock>,
    client: Result<reqwest::Client, reqwest::Error>,
    token_url: String,
    client_id: &'static str,
    label_locks: KeyedMutex,
}

impl RefreshingCredentialStore {
    pub fn new(inner: Arc<dyn CredentialStore>, clock: Arc<dyn Clock>) -> Self {
        Self::with_token_url(inner, clock, TOKEN_URL.to_string(), GITHUB_APP_CLIENT_ID)
    }

    pub(crate) fn with_token_url(
        inner: Arc<dyn CredentialStore>,
        clock: Arc<dyn Clock>,
        token_url: String,
        client_id: &'static str,
    ) -> Self {
        let client = crate::actions::http::client();
        Self {
            inner,
            clock,
            client,
            token_url,
            client_id,
            label_locks: KeyedMutex::default(),
        }
    }

    /// Refreshes and persists an expiring credential before returning it. A
    /// PAT (no `refresh_token`/`expires_at`) passes through unchanged.
    pub async fn get(&self, label: &str) -> Result<Option<Credentials>, CredentialError> {
        let Some(creds) = self.inner.get(label).await else {
            return Ok(None);
        };
        if !self.needs_refresh(&creds) {
            return Ok(Some(creds));
        }

        let _guard = self.label_locks.acquire(label).await;

        // Re-read under the lock: a concurrent waiter may already have
        // refreshed and persisted while this call queued behind it.
        let Some(creds) = self.inner.get(label).await else {
            return Ok(None);
        };
        if !self.needs_refresh(&creds) {
            return Ok(Some(creds));
        }

        let refreshed = self.refresh(label, &creds).await?;
        self.inner.set(label, refreshed.clone()).await?;
        Ok(Some(refreshed))
    }

    fn needs_refresh(&self, creds: &Credentials) -> bool {
        let (Some(_), Some(expires_at)) = (&creds.refresh_token, creds.expires_at) else {
            return false;
        };
        expires_at.saturating_sub(self.clock.now().timestamp_millis()) <= REFRESH_SKEW_MS
    }

    async fn refresh(
        &self,
        label: &str,
        creds: &Credentials,
    ) -> Result<Credentials, CredentialError> {
        if self.client_id.is_empty() {
            return Err(refresh_failed(
                label,
                "no GitHub App client ID is configured",
            ));
        }
        let refresh_token = creds.refresh_token.as_deref().unwrap_or_default();
        let response = self
            .client
            .as_ref()
            .map_err(|err| refresh_failed(label, &err.to_string()))?
            .post(&self.token_url)
            .header("Accept", "application/json")
            .form(&[
                ("client_id", self.client_id),
                ("grant_type", "refresh_token"),
                ("refresh_token", refresh_token),
            ])
            .send()
            .await
            .map_err(|err| refresh_failed(label, &err.to_string()))?;
        let body = response
            .text()
            .await
            .map_err(|err| refresh_failed(label, &err.to_string()))?;
        let parsed: RefreshBody = serde_json::from_str(&body)
            .map_err(|err| refresh_failed(label, &format!("unexpected response ({err})")))?;
        let Some(access_token) = parsed.access_token else {
            let reason = parsed
                .error_description
                .or(parsed.error)
                .unwrap_or_else(|| "no access token in response".to_string());
            return Err(refresh_failed(label, &reason));
        };
        let now_ms = self.clock.now().timestamp_millis();
        let expires_at = parsed.expires_in.map(|secs| expiry_ms(now_ms, secs));
        Ok(Credentials {
            kind: creds.kind,
            token: access_token,
            extra: creds.extra.clone(),
            refresh_token: parsed.refresh_token.or_else(|| creds.refresh_token.clone()),
            expires_at,
        })
    }
}

#[derive(Debug, Deserialize)]
struct RefreshBody {
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    error: Option<String>,
    error_description: Option<String>,
}

/// `now + expires_in`, saturating: the lifetime comes from the token
/// endpoint, and an absurd one must not overflow (a panic in debug builds, a
/// wrapped expiry in the past in release ones).
fn expiry_ms(now_ms: i64, expires_in_secs: u64) -> i64 {
    i64::try_from(expires_in_secs)
        .ok()
        .and_then(|secs| secs.checked_mul(1000))
        .and_then(|ms| now_ms.checked_add(ms))
        .unwrap_or(i64::MAX)
}

fn refresh_failed(label: &str, reason: &str) -> CredentialError {
    CredentialError::RefreshFailed {
        label: label.to_string(),
        reason: reason.to_string(),
    }
}
