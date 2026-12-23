//! The store a daemon runs with. A label found in the plaintext file always
//! wins over the keychain: a keychain write removes the file's copy, so one
//! that is still there is the newer value.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_types::BoxFuture;
use mainframe_types::credential::CredentialStorage;
use tokio::sync::Mutex;
use zeroize::Zeroizing;

use super::file_store::FileCredentialStore;
use super::keychain::{Keychain, KeychainState};
use super::label_index::LabelIndex;
use super::{CredentialError, CredentialStore, Credentials, SecretValue};

pub struct SecureCredentialStore {
    keychain: Keychain,
    index: LabelIndex,
    file: FileCredentialStore,
    file_path: PathBuf,
    plaintext_allowed: bool,
    plaintext_accepted: AtomicBool,
    /// Keeps concurrent writes of one label in the same order in the keychain,
    /// the index and the file.
    writes: Mutex<()>,
}

impl SecureCredentialStore {
    pub(super) async fn load(
        keychain: Keychain,
        index_path: PathBuf,
        file_path: PathBuf,
        plaintext_allowed: bool,
    ) -> Self {
        Self {
            keychain,
            index: LabelIndex::load(index_path).await,
            file: FileCredentialStore::load(file_path.clone()).await,
            file_path,
            plaintext_allowed,
            plaintext_accepted: AtomicBool::new(false),
            writes: Mutex::default(),
        }
    }

    /// A working keychain ends an earlier acceptance of the plaintext file, so
    /// one that disappears again asks again.
    pub async fn keychain_state(&self) -> KeychainState {
        let state = self.keychain.state().await;
        if state == KeychainState::Available {
            self.set_plaintext_accepted(false);
        }
        state
    }

    pub fn allows_plaintext(&self) -> bool {
        self.plaintext_allowed
    }

    /// The caller keeps the record of the user's choice; the store obeys it.
    pub fn set_plaintext_accepted(&self, accepted: bool) {
        let accepted = accepted && self.plaintext_allowed;
        self.plaintext_accepted.store(accepted, Ordering::Release);
    }

    pub fn plaintext_accepted(&self) -> bool {
        self.plaintext_accepted.load(Ordering::Acquire)
    }

    /// The labels whose value sits in the plaintext file.
    pub async fn plaintext_labels(&self) -> Vec<String> {
        self.file.labels().await
    }

    /// Where a value saved now would go, or why it cannot be saved.
    pub async fn storage_for_new(&self) -> Result<CredentialStorage, CredentialError> {
        match self.keychain_state().await {
            KeychainState::Available => Ok(CredentialStorage::Keychain),
            KeychainState::Locked => Err(CredentialError::Locked),
            KeychainState::Unavailable if self.plaintext_accepted() => {
                Ok(CredentialStorage::Plaintext)
            }
            KeychainState::Unavailable => Err(self.no_keychain()),
        }
    }

    fn no_keychain(&self) -> CredentialError {
        if self.plaintext_allowed {
            CredentialError::PlaintextNotAccepted
        } else {
            CredentialError::Unavailable
        }
    }

    /// Saves in no weaker place than `storage`.
    pub async fn set_value(
        &self,
        label: &str,
        value: SecretValue,
        storage: CredentialStorage,
    ) -> Result<(), CredentialError> {
        let creds = Credentials::token(value.into_plain());
        let plaintext_ok = storage == CredentialStorage::Plaintext && self.plaintext_accepted();
        self.save(label, creds, plaintext_ok).await
    }

    pub async fn get_value(&self, label: &str) -> Result<Option<SecretValue>, CredentialError> {
        let creds = self.get(label).await?;
        Ok(creds.map(|creds| SecretValue::new(creds.token)))
    }

    /// Moves every plaintext entry into the keychain and removes the file once
    /// it is empty, so a working keychain leaves no copy on disk. What fails
    /// stays in the file for the next boot.
    pub(super) async fn adopt_plaintext(&self) {
        let labels = self.file.labels().await;
        let mut moved = 0usize;
        for label in &labels {
            let Ok(Some(creds)) = self.file.get(label).await else {
                continue;
            };
            match self.save(label, creds, false).await {
                Ok(()) => moved += 1,
                Err(err) => tracing::error!(
                    label,
                    error = %err,
                    "failed to move a stored credential into the keychain; it stays in the \
                     plaintext file until the next boot"
                ),
            }
        }
        if labels.is_empty() || moved != labels.len() {
            return;
        }
        match tokio::fs::remove_file(&self.file_path).await {
            Ok(()) => tracing::info!(count = moved, "moved stored credentials into the keychain"),
            Err(err) => tracing::warn!(error = %err, "could not remove the empty credential file"),
        }
    }

    async fn save(
        &self,
        label: &str,
        creds: Credentials,
        plaintext_ok: bool,
    ) -> Result<(), CredentialError> {
        let _order = self.writes.lock().await;
        self.write(label, creds, plaintext_ok).await
    }

    /// The caller holds the `writes` lock.
    async fn write(
        &self,
        label: &str,
        creds: Credentials,
        plaintext_ok: bool,
    ) -> Result<(), CredentialError> {
        let secret = Zeroizing::new(serde_json::to_string(&creds)?);
        match self.save_in_keychain(label, secret).await {
            Ok(()) => {
                self.set_plaintext_accepted(false);
                if self.file.contains(label).await {
                    self.file.delete(label).await?;
                }
                Ok(())
            }
            Err(CredentialError::Unavailable) if plaintext_ok => self.file.set(label, creds).await,
            Err(CredentialError::Unavailable) => Err(self.no_keychain()),
            Err(err) => Err(err),
        }
    }

    async fn read(&self, label: &str) -> Result<Option<Credentials>, CredentialError> {
        if let Some(creds) = self.file.get(label).await? {
            return Ok(Some(creds));
        }
        if !self.index.contains(label).await {
            return Ok(None);
        }
        let Some(json) = self.keychain.get(label).await? else {
            return Ok(None);
        };
        serde_json::from_str(&json).map(Some).map_err(|err| {
            let error = super::redacted_json_error(&err);
            tracing::error!(label, error, "keychain credential is malformed");
            CredentialError::Malformed(label.to_string())
        })
    }

    async fn may_renew_in_file(&self, label: &str) -> bool {
        self.plaintext_allowed && (self.plaintext_accepted() || self.file.contains(label).await)
    }

    /// Indexes the label first: an indexed label without a secret reads as
    /// absent, while a secret nobody indexed could never be found or deleted.
    /// A write nobody answered may still land, so its label stays.
    async fn save_in_keychain(
        &self,
        label: &str,
        secret: Zeroizing<String>,
    ) -> Result<(), CredentialError> {
        let added = self.index.insert(label).await?;
        let saved = self.keychain.set(label, secret).await;
        if matches!(&saved, Err(err) if !matches!(err, CredentialError::Unanswered))
            && added
            && let Err(err) = self.index.remove(label).await
        {
            tracing::warn!(label, error = %err, "could not take back a credential label");
        }
        saved
    }
}

impl CredentialStore for SecureCredentialStore {
    fn get<'a>(
        &'a self,
        label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>> {
        Box::pin(self.read(label))
    }

    fn set<'a>(
        &'a self,
        label: &'a str,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(self.save(label, creds, self.plaintext_accepted()))
    }

    fn check_renewable<'a>(&'a self, label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async move {
            match self.storage_for_new().await {
                Err(CredentialError::PlaintextNotAccepted)
                    if self.may_renew_in_file(label).await =>
                {
                    Ok(())
                }
                other => other.map(|_| ()),
            }
        })
    }

    fn renew<'a>(
        &'a self,
        label: &'a str,
        previous: &'a Credentials,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<bool, CredentialError>> {
        Box::pin(async move {
            let _order = self.writes.lock().await;
            if self.read(label).await?.as_ref() != Some(previous) {
                return Ok(false);
            }
            let plaintext_ok = self.may_renew_in_file(label).await;
            self.write(label, creds, plaintext_ok).await?;
            Ok(true)
        })
    }

    fn delete<'a>(&'a self, label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async move {
            let _order = self.writes.lock().await;
            let indexed = self.index.contains(label).await;
            match self.keychain.delete(label).await {
                Ok(()) => {}
                // Nothing says the keychain ever held it, and this computer
                // may have none.
                Err(CredentialError::Unavailable) if !indexed && self.plaintext_allowed => {}
                Err(err) => return Err(err),
            }
            if indexed {
                self.index.remove(label).await?;
            }
            if self.file.contains(label).await {
                self.file.delete(label).await?;
            }
            Ok(())
        })
    }

    fn labels(&self) -> BoxFuture<'_, Vec<String>> {
        Box::pin(async move {
            let mut labels = self.index.labels().await;
            labels.extend(self.file.labels().await);
            labels.into_iter().collect()
        })
    }
}
