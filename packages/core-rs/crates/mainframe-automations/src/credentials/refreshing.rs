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

    pub fn with_github(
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
        let creds = self.fresh(label).await?;
        if creds.is_some() {
            self.inner.note_used(label).await;
        }
        Ok(creds)
    }

    /// Every stored value, to take it out of a text. An error when one of them cannot be read.
    pub(crate) async fn all(&self) -> Result<Vec<Credentials>, CredentialError> {
        let mut all = Vec::new();
        for label in self.inner.labels().await {
            all.extend(self.inner.get(&label).await?);
        }
        Ok(all)
    }

    async fn fresh(self: &Arc<Self>, label: &str) -> Result<Option<Credentials>, CredentialError> {
        let Some(creds) = self.inner.get(label).await? else {
            return Ok(None);
        };
        if !self.needs_refresh(&creds) {
            return Ok(Some(creds));
        }

        let guard = self.label_locks.acquire(label).await;
        let (store, label) = (Arc::clone(self), label.to_string());
        // Detached: GitHub kills the old token as it answers, so a cancelled step must not lose the
        // new one.
        let refresh = async move {
            let _guard = guard;
            store.refresh_stored(&label).await
        };
        tokio::spawn(refresh).await.map_err(std::io::Error::other)?
    }

    /// Call it under the label's lock.
    async fn refresh_stored(&self, label: &str) -> Result<Option<Credentials>, CredentialError> {
        // Re-read under the lock: a concurrent waiter may already have
        // refreshed and persisted while this call queued behind it.
        let Some(creds) = self.inner.get(label).await? else {
            return Ok(None);
        };
        if !self.needs_refresh(&creds) {
            return Ok(Some(creds));
        }

        self.inner.check_renewable(label).await?;
        let refreshed = self.refresh(label, &creds).await?;
        if self.inner.renew(label, &creds, refreshed.clone()).await? {
            return Ok(Some(refreshed));
        }
        self.inner.get(label).await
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
            .map_err(|err| refresh_failed(label, err))?;
        let refresh_token = creds.refresh_token.as_deref().unwrap_or_default();
        let grant = github
            .refresh(refresh_token)
            .await
            .map_err(|err| refresh_failed(label, &err))?;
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
fn refresh_failed(label: &str, err: &DeviceFlowError) -> CredentialError {
    let reason = match err {
        DeviceFlowError::Rejected(description) => description.clone(),
        other => other.to_string(),
    };
    CredentialError::RefreshFailed {
        label: label.to_string(),
        reason,
    }
}
