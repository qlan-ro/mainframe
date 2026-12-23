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
//! refresh token and log the user out. Every refresh queues behind the lock
//! and re-checks expiry after acquiring it, so a stampede produces exactly one
//! live refresh call. Writes take the same lock, so a refresh in flight cannot
//! put an old account's token back over one the user just connected.

use std::sync::Arc;

use mainframe_github::device::{DeviceFlowError, GithubDeviceFlow};
use mainframe_runtime::sync::KeyedMutex;

use crate::ports::Clock;

use super::{CredentialError, CredentialStore, Credentials};

/// Refresh once expiry is within 5 minutes — comfortably inside the 8h user
/// token lifetime, so a step never races the deadline mid-run.
const REFRESH_SKEW_MS: i64 = 5 * 60 * 1000;

pub struct RefreshingCredentialStore {
    inner: Arc<dyn CredentialStore>,
    clock: Arc<dyn Clock>,
    /// A build failure is kept and reported by the first refresh.
    github: Result<GithubDeviceFlow, DeviceFlowError>,
    label_locks: KeyedMutex,
}

impl RefreshingCredentialStore {
    pub fn new(inner: Arc<dyn CredentialStore>, clock: Arc<dyn Clock>) -> Self {
        Self::with_github(inner, clock, GithubDeviceFlow::new())
    }

    pub(crate) fn with_github(
        inner: Arc<dyn CredentialStore>,
        clock: Arc<dyn Clock>,
        github: Result<GithubDeviceFlow, DeviceFlowError>,
    ) -> Self {
        Self {
            inner,
            clock,
            github,
            label_locks: KeyedMutex::default(),
        }
    }

    /// Refreshes and persists an expiring credential before returning it. A
    /// PAT (no `refresh_token`/`expires_at`) passes through unchanged.
    pub async fn get(
        self: &Arc<Self>,
        label: &str,
    ) -> Result<Option<Credentials>, CredentialError> {
        let Some(creds) = self.inner.get(label).await? else {
            return Ok(None);
        };
        if !self.needs_refresh(&creds) {
            return Ok(Some(creds));
        }

        // Detached: once GitHub has answered, the old refresh token is dead, so a
        // caller that goes away must not take the new one with it.
        let store = Arc::clone(self);
        let owned_label = label.to_string();
        tokio::spawn(async move { store.refresh_stored(&owned_label).await })
            .await
            .unwrap_or_else(|err| Err(refresh_failed(label, err.to_string())))
    }

    /// What is stored under `label`, as it is, without a refresh.
    pub(crate) async fn stored(&self, label: &str) -> Result<Option<Credentials>, CredentialError> {
        self.inner.get(label).await
    }

    pub async fn set(&self, label: &str, creds: Credentials) -> Result<(), CredentialError> {
        let _guard = self.label_locks.acquire(label).await;
        self.inner.set(label, creds).await
    }

    pub(crate) async fn delete(&self, label: &str) -> Result<(), CredentialError> {
        let _guard = self.label_locks.acquire(label).await;
        self.inner.delete(label).await
    }

    pub(crate) async fn labels(&self) -> Vec<String> {
        self.inner.labels().await
    }

    /// The secret under `label`, stored from `make` first if there is none.
    /// Two callers at once get the same one.
    pub(crate) async fn get_or_create(
        &self,
        label: &str,
        make: impl FnOnce() -> Credentials,
    ) -> Result<Credentials, CredentialError> {
        let _guard = self.label_locks.acquire(label).await;
        if let Some(existing) = self.inner.get(label).await? {
            return Ok(existing);
        }
        let created = make();
        self.inner.set(label, created.clone()).await?;
        Ok(created)
    }

    async fn refresh_stored(&self, label: &str) -> Result<Option<Credentials>, CredentialError> {
        let _guard = self.label_locks.acquire(label).await;

        // Re-read under the lock: a concurrent waiter may already have
        // refreshed and persisted while this call queued behind it.
        let Some(creds) = self.inner.get(label).await? else {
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
        let github = self
            .github
            .as_ref()
            .map_err(|err| refresh_failed(label, rejection(err)))?;
        let refresh_token = creds.refresh_token.as_deref().unwrap_or_default();
        let grant = github
            .refresh(refresh_token)
            .await
            .map_err(|err| refresh_failed(label, rejection(&err)))?;
        Ok(Credentials {
            kind: creds.kind,
            expires_at: grant.expires_at_ms(self.clock.now().timestamp_millis()),
            token: grant.access_token,
            extra: creds.extra.clone(),
            refresh_token: grant.refresh_token.or_else(|| creds.refresh_token.clone()),
        })
    }
}

/// GitHub's own description for a refused refresh; the error's text otherwise.
fn rejection(err: &DeviceFlowError) -> String {
    match err {
        DeviceFlowError::Rejected(description) => description.clone(),
        other => other.to_string(),
    }
}

fn refresh_failed(label: &str, reason: String) -> CredentialError {
    CredentialError::RefreshFailed {
        label: label.to_string(),
        reason,
    }
}
