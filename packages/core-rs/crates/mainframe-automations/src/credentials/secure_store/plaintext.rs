//! The plaintext file next to the keychain: moving out of it, and renewing a
//! token that still sits in it.

use super::SecureCredentialStore;
use crate::credentials::keychain::KeychainState;
use crate::credentials::{CredentialError, CredentialStore as _, Credentials};

impl SecureCredentialStore {
    /// Moves every plaintext entry into the keychain and removes the file once
    /// it is empty, so a working keychain leaves no copy on disk. What fails
    /// stays in the file for the next boot.
    pub(in super::super) async fn adopt_plaintext(&self) {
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

    pub(super) async fn is_in_usable_file(&self, label: &str) -> bool {
        self.plaintext_allowed && self.file.contains(label).await
    }

    /// The keychain could not delete `label`: at least the readable copy goes.
    pub(super) async fn drop_file_copy(
        &self,
        label: &str,
        keychain: CredentialError,
    ) -> CredentialError {
        if !self.file.contains(label).await {
            return keychain;
        }
        match self.file.delete(label).await {
            Ok(()) => CredentialError::OlderValueRemains(Box::new(keychain)),
            Err(err) => err,
        }
    }

    pub(super) async fn may_renew_in_file(&self, label: &str) -> bool {
        self.plaintext_accepted() || self.is_in_usable_file(label).await
    }

    /// The caller holds the `writes` lock. The issuer already ended the old
    /// token, so a locked keychain must not lose the new one.
    pub(super) async fn write_renewed(
        &self,
        label: &str,
        creds: Credentials,
    ) -> Result<(), CredentialError> {
        let in_file = self.is_in_usable_file(label).await;
        if in_file && self.keychain_state().await == KeychainState::Locked {
            return self.file.set(label, creds).await;
        }
        let plaintext_ok = self.may_renew_in_file(label).await;
        match self.write(label, creds.clone(), plaintext_ok).await {
            Err(CredentialError::Locked | CredentialError::Unanswered) if in_file => {
                self.file.set(label, creds).await
            }
            written => written,
        }
    }
}
