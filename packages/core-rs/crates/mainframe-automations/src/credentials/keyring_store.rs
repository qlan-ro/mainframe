//! OS-keychain-backed `CredentialStore`: a pasted PAT belongs in the platform
//! keychain, not a 0600 JSON file. `KeyringBackend` is the seam tests stand in
//! for — the `keyring` crate's own mock module can't fill that role, because
//! its `MockCredentialBuilder::build` ignores `service`/`user` and hands back a
//! fresh, unpersisted `MockCredential` on every `Entry::new` call, and this
//! store opens a fresh `Entry` per operation. A homegrown fake is the only way
//! to assert persistence across `get`/`set`/`delete` without touching (or
//! prompting for) the real OS keychain in tests.

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;

use mainframe_types::BoxFuture;
use tokio::sync::RwLock;

use super::{CredentialError, CredentialStore, Credentials};

/// One secret slot, addressed by label. Calls block: the OS may be waiting for
/// the user to unlock the keychain.
pub(crate) trait KeyringBackend: Send + Sync + 'static {
    fn get(&self, label: &str) -> Result<Option<String>, keyring::Error>;
    fn set(&self, label: &str, secret: &str) -> Result<(), keyring::Error>;
    /// Deleting an absent label is not an error — `CredentialStore::delete`
    /// on an already-gone label is a no-op for every backend.
    fn delete(&self, label: &str) -> Result<(), keyring::Error>;
}

/// Its own service namespace, separate from the Tauri shell's
/// `daemons.rs` remote-pairing-token entries — this crate stores
/// automation connector credentials, a different secret class.
const SERVICE: &str = "mainframe-automations";

pub(crate) struct SystemKeyringBackend;

impl SystemKeyringBackend {
    pub(crate) fn new() -> Self {
        Self
    }
}

impl KeyringBackend for SystemKeyringBackend {
    fn get(&self, label: &str) -> Result<Option<String>, keyring::Error> {
        match keyring::Entry::new(SERVICE, label)?.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(err) => Err(err),
        }
    }

    fn set(&self, label: &str, secret: &str) -> Result<(), keyring::Error> {
        keyring::Entry::new(SERVICE, label)?.set_password(secret)
    }

    fn delete(&self, label: &str) -> Result<(), keyring::Error> {
        match keyring::Entry::new(SERVICE, label)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err),
        }
    }
}

/// `CredentialStore` over a `KeyringBackend`. Keychains can't be enumerated
/// cross-platform, so a small label index — just the label strings, the
/// same information `GET /api/automation-credentials` already exposes, never
/// a secret — persists beside it to answer `labels()`.
pub(crate) struct KeyringCredentialStore<B: KeyringBackend> {
    backend: Arc<B>,
    index_path: PathBuf,
    recovery_required: bool,
    labels: RwLock<BTreeSet<String>>,
}

impl<B: KeyringBackend> KeyringCredentialStore<B> {
    /// Loads the label index the way `FileCredentialStore::load` loads its
    /// file, so a malformed index is kept for recovery rather than replaced.
    pub(crate) async fn load(backend: Arc<B>, index_path: PathBuf) -> Self {
        let labels = super::load_json_file(&index_path).await;
        Self {
            backend,
            index_path,
            recovery_required: labels.is_none(),
            labels: RwLock::new(labels.unwrap_or_default()),
        }
    }

    async fn persist_index(&self, labels: &BTreeSet<String>) -> Result<(), CredentialError> {
        let json = serde_json::to_string_pretty(labels)?;
        if let Some(parent) = self.index_path.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        mainframe_runtime::fs::write_atomic(&self.index_path, json.as_bytes(), false)
            .await
            .map_err(|error| error.source)?;
        Ok(())
    }
}

/// Runs one keychain operation off the async workers.
pub(super) async fn off_thread<B: KeyringBackend, T: Send + 'static>(
    backend: &Arc<B>,
    operation: impl FnOnce(&B) -> Result<T, keyring::Error> + Send + 'static,
) -> Result<T, CredentialError> {
    let backend = Arc::clone(backend);
    let result = tokio::task::spawn_blocking(move || operation(&backend))
        .await
        .map_err(std::io::Error::other)?;
    Ok(result?)
}

impl<B: KeyringBackend> CredentialStore for KeyringCredentialStore<B> {
    fn get<'a>(
        &'a self,
        label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>> {
        Box::pin(async move {
            if self.recovery_required {
                return Err(CredentialError::RecoveryRequired);
            }
            if !self.labels.read().await.contains(label) {
                return Ok(None);
            }
            let key = label.to_string();
            let stored = off_thread(&self.backend, move |backend| backend.get(&key)).await?;
            let Some(json) = stored else {
                return Ok(None);
            };
            serde_json::from_str(&json).map(Some).map_err(|err| {
                let error = super::redacted_json_error(&err);
                tracing::error!(label, error, "keychain credential is malformed");
                CredentialError::Malformed(label.to_string())
            })
        })
    }

    fn set<'a>(
        &'a self,
        label: &'a str,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async move {
            let json = serde_json::to_string(&creds)?;
            // Held across the keychain write too, so concurrent mutations of
            // one label reach the keychain and the index in the same order.
            if self.recovery_required {
                return Err(CredentialError::RecoveryRequired);
            }
            let mut labels = self.labels.write().await;
            let key = label.to_string();
            off_thread(&self.backend, move |backend| backend.set(&key, &json)).await?;
            let mut next = labels.clone();
            next.insert(label.to_string());
            self.persist_index(&next).await?;
            *labels = next;
            Ok(())
        })
    }

    fn delete<'a>(&'a self, label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async move {
            if self.recovery_required {
                return Err(CredentialError::RecoveryRequired);
            }
            let mut labels = self.labels.write().await;
            let key = label.to_string();
            off_thread(&self.backend, move |backend| backend.delete(&key)).await?;
            let mut next = labels.clone();
            next.remove(label);
            self.persist_index(&next).await?;
            *labels = next;
            Ok(())
        })
    }

    fn labels(&self) -> BoxFuture<'_, Vec<String>> {
        Box::pin(async move { self.labels.read().await.iter().cloned().collect() })
    }
}
