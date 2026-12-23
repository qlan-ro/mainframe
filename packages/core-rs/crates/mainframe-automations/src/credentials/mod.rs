//! Credential storage. `CredentialStore` is the contract every caller depends
//! on; `FileCredentialStore` (plaintext JSON at 0600) is the fallback for
//! headless Linux or a keychain that isn't reachable. `keyring_store` is the
//! OS-keychain-backed impl; `boot::build_credential_store` is where a daemon
//! picks between them (logs the choice, migrates an existing plaintext file
//! into the keychain the first time it becomes available). This crate is the
//! only reader of the file, so the on-disk shape is its alone to evolve.
//! Secrets never enter template scope or step I/O.

use std::collections::BTreeMap;
use std::fmt;
use std::path::{Path, PathBuf};

use mainframe_types::BoxFuture;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tokio::sync::RwLock;

mod boot;
mod keyring_store;
mod refreshing;

pub use boot::build_credential_store;
pub use refreshing::RefreshingCredentialStore;

#[cfg(test)]
mod keyring_tests;
#[cfg(test)]
mod refreshing_tests;

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Credentials {
    pub kind: CredentialKind,
    pub token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra: Option<BTreeMap<String, String>>,
    /// Set only for a GitHub-App-issued token (device flow); absent for a
    /// pasted PAT, which means "never refresh" (`RefreshingCredentialStore`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    /// Epoch ms. Absent alongside `refresh_token` for a pasted PAT.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CredentialKind {
    Token,
}

impl Credentials {
    /// A bare secret: nothing to refresh, no expiry.
    pub fn token(token: impl Into<String>) -> Self {
        Self {
            kind: CredentialKind::Token,
            token: token.into(),
            extra: None,
            refresh_token: None,
            expires_at: None,
        }
    }
}

/// Manual Debug: `token`, `extra`, and `refresh_token` are secret material
/// and must not reach logs or error messages.
impl fmt::Debug for Credentials {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Credentials")
            .field("kind", &self.kind)
            .field("token", &"[redacted]")
            .field(
                "extra",
                &self.extra.as_ref().map(|e| {
                    e.keys()
                        .map(|k| (k.as_str(), "[redacted]"))
                        .collect::<BTreeMap<_, _>>()
                }),
            )
            .field(
                "refresh_token",
                &self.refresh_token.as_ref().map(|_| "[redacted]"),
            )
            .field("expires_at", &self.expires_at)
            .finish()
    }
}

#[derive(Debug, thiserror::Error)]
pub enum CredentialError {
    #[error(
        "the stored credentials cannot be read; restore the credential file and restart the daemon"
    )]
    RecoveryRequired,
    #[error("credential store write failed: {0}")]
    Io(#[from] std::io::Error),
    #[error("credential store serialization failed: {0}")]
    Json(#[from] serde_json::Error),
    #[error("credential '{0}' is stored but malformed; connect it again")]
    Malformed(String),
    #[error("the OS keychain could not be used: {0}")]
    Keyring(#[from] keyring::Error),
    /// A `RefreshingCredentialStore` couldn't renew an expired GitHub-App
    /// token — surfaced verbatim as a step failure (contract: matches the
    /// `credential '<label>' not found` naming style).
    #[error(
        "credential '{label}' expired and refresh failed: {reason} — reconnect GitHub in Settings"
    )]
    RefreshFailed { label: String, reason: String },
}

pub trait CredentialStore: Send + Sync {
    /// `Ok(None)` only when nothing is stored: a store that cannot be read is an
    /// error, or a caller would replace a credential that is still there.
    fn get<'a>(
        &'a self,
        label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>>;
    fn set<'a>(
        &'a self,
        label: &'a str,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<(), CredentialError>>;
    fn delete<'a>(&'a self, label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>>;
    fn labels(&self) -> BoxFuture<'_, Vec<String>>;
}

pub struct FileCredentialStore {
    path: PathBuf,
    recovery_required: bool,
    cache: RwLock<BTreeMap<String, Credentials>>,
}

impl FileCredentialStore {
    /// Reads the file once at construction (see `load_json_file`).
    pub async fn load(path: PathBuf) -> Self {
        let cache = load_json_file(&path).await;
        Self {
            path,
            recovery_required: cache.is_none(),
            cache: RwLock::new(cache.unwrap_or_default()),
        }
    }

    /// The caller holds the write lock so persisted updates remain ordered, and
    /// publishes `cache` to readers only once it is on disk.
    async fn persist(&self, cache: &BTreeMap<String, Credentials>) -> Result<(), CredentialError> {
        if self.recovery_required {
            return Err(CredentialError::RecoveryRequired);
        }
        let json = serde_json::to_string_pretty(cache)?;
        if let Some(parent) = self.path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        mainframe_runtime::fs::write_atomic(&self.path, json.as_bytes(), true)
            .await
            .map_err(|error| error.source)?;
        Ok(())
    }
}

impl CredentialStore for FileCredentialStore {
    fn get<'a>(
        &'a self,
        label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>> {
        Box::pin(async move {
            if self.recovery_required {
                return Err(CredentialError::RecoveryRequired);
            }
            Ok(self.cache.read().await.get(label).cloned())
        })
    }

    fn set<'a>(
        &'a self,
        label: &'a str,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async move {
            let mut cache = self.cache.write().await;
            let mut next = cache.clone();
            next.insert(label.to_string(), creds);
            self.persist(&next).await?;
            *cache = next;
            Ok(())
        })
    }

    fn delete<'a>(&'a self, label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async move {
            let mut cache = self.cache.write().await;
            let mut next = cache.clone();
            next.remove(label);
            self.persist(&next).await?;
            *cache = next;
            Ok(())
        })
    }

    fn labels(&self) -> BoxFuture<'_, Vec<String>> {
        Box::pin(async move { self.cache.read().await.keys().cloned().collect() })
    }
}

/// Reads a JSON file this module owns. A missing file is a fresh, empty
/// value. A file that cannot be read or parsed is moved aside to
/// `<name>.invalid.<epoch-ms>` before starting empty, because the next write
/// would otherwise replace what may be the only copy of a stored credential.
async fn load_json_file<T: DeserializeOwned + Default>(path: &Path) -> Option<T> {
    let error = match tokio::fs::read(path).await {
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(value) => return Some(value),
            Err(err) => redacted_json_error(&err),
        },
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Some(T::default()),
        Err(err) => err.to_string(),
    };
    let mut aside = path.as_os_str().to_owned();
    aside.push(format!(".invalid.{}", mainframe_types::time::now_ms()));
    match tokio::fs::rename(path, &aside).await {
        Ok(()) => tracing::error!(
            error,
            file_path = %path.display(),
            moved_to = %Path::new(&aside).display(),
            "credential file unreadable; moved aside and starting empty"
        ),
        Err(rename_error) => {
            tracing::error!(
            error,
            rename_error = %rename_error,
            file_path = %path.display(),
            "credential file unreadable and could not be moved aside; writes disabled"
            );
            return None;
        }
    }
    Some(T::default())
}

/// A serde error without its message: serde quotes the offending value, and
/// in these files that value can be a token.
pub(crate) fn redacted_json_error(err: &serde_json::Error) -> String {
    format!(
        "{:?} error at line {} column {}",
        err.classify(),
        err.line(),
        err.column()
    )
}
