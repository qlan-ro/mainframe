//! The plaintext JSON store at mode 0600, for a computer without a keychain.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use mainframe_types::BoxFuture;
use serde::de::DeserializeOwned;
use tokio::sync::RwLock;

use super::{CredentialError, CredentialStore, Credentials};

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

    pub(super) async fn contains(&self, label: &str) -> bool {
        self.cache.read().await.contains_key(label)
    }
}

impl CredentialStore for FileCredentialStore {
    fn get<'a>(
        &'a self,
        label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>> {
        Box::pin(async move { Ok(self.cache.read().await.get(label).cloned()) })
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

    fn renew<'a>(
        &'a self,
        label: &'a str,
        previous: &'a Credentials,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<bool, CredentialError>> {
        Box::pin(async move {
            let mut cache = self.cache.write().await;
            if cache.get(label) != Some(previous) {
                return Ok(false);
            }
            let mut next = cache.clone();
            next.insert(label.to_string(), creds);
            self.persist(&next).await?;
            *cache = next;
            Ok(true)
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
pub(super) async fn load_json_file<T: DeserializeOwned + Default>(path: &Path) -> Option<T> {
    let error = match tokio::fs::read(path).await {
        Ok(bytes) => match serde_json::from_slice(&bytes) {
            Ok(value) => return Some(value),
            Err(err) => super::redacted_json_error(&err),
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
