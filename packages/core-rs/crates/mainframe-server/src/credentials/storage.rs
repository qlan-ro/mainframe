//! Where values go: the keychain, or a plaintext file the user accepted on a
//! computer without one.

use mainframe_automations::credentials::{CredentialError, KeychainState, SecureCredentialStore};
use mainframe_types::credential::{CredentialStatus, CredentialStorage, SigningKey, StorageState};
use mainframe_types::time::now_iso8601;

use super::{CredentialFailure, CredentialService, canonical, records};
use crate::db::Db;

const SETTINGS: &str = "credentials";
const PLAINTEXT_ACCEPTED: &str = "plaintextAcceptedAt";

/// Applies the recorded choice to a store that just started.
pub(super) async fn restore_acceptance(db: &Db, store: &SecureCredentialStore) {
    let recorded = db
        .call(|db| db.settings.get(SETTINGS, PLAINTEXT_ACCEPTED))
        .await;
    match recorded {
        Ok(Some(_)) => {
            store.set_plaintext_accepted(true);
            follow_acceptance(db, store, store.keychain_state()).await;
        }
        Ok(None) => {}
        Err(err) => tracing::error!(error = %err, "the plaintext choice could not be read"),
    }
}

/// Runs a call that uses the keychain. The store ends the acceptance when it
/// finds a working one, and the record follows.
pub(super) async fn follow_acceptance<T>(
    db: &Db,
    store: &SecureCredentialStore,
    call: impl Future<Output = T>,
) -> T {
    let accepted = store.plaintext_accepted();
    let answer = call.await;
    if accepted && !store.plaintext_accepted() {
        forget_acceptance(db).await;
    }
    answer
}

/// A failure is only logged: the next start with a working keychain repeats it.
async fn forget_acceptance(db: &Db) {
    let removed = db
        .call(|db| db.settings.delete(SETTINGS, PLAINTEXT_ACCEPTED))
        .await;
    if let Err(err) = removed {
        tracing::error!(error = %err, "the plaintext choice could not be withdrawn");
    }
}

impl CredentialService {
    async fn keychain_state(&self) -> KeychainState {
        follow_acceptance(&self.db, &self.store, self.store.keychain_state()).await
    }

    /// Where a value approved now would go. It refuses early what the store
    /// would refuse after the request is used up.
    pub(super) async fn storage_for_new(&self) -> Result<CredentialStorage, CredentialError> {
        follow_acceptance(&self.db, &self.store, self.store.storage_for_new()).await
    }

    pub async fn status(&self) -> Result<CredentialStatus, CredentialFailure> {
        let storage = match self.keychain_state().await {
            KeychainState::Available => StorageState::Keychain,
            KeychainState::Locked => StorageState::Locked,
            KeychainState::Unavailable if self.store.plaintext_accepted() => {
                StorageState::Plaintext
            }
            KeychainState::Unavailable => StorageState::Unavailable,
        };
        let (worker_id, key) = self
            .query(|db| {
                let worker_id = db.project_bots.consult_origin()?;
                Ok((worker_id, records::signing_key(db.connection())?))
            })
            .await?;
        let signing_key = key
            .map(|(public_key, registered_at)| {
                canonical::key_id(&public_key).map(|key_id| SigningKey {
                    key_id,
                    registered_at,
                })
            })
            .transpose()?;
        Ok(CredentialStatus {
            worker_id,
            storage,
            plaintext_allowed: self.store.allows_plaintext(),
            plaintext_entries: self.store.plaintext_labels().await.len(),
            signing_key,
        })
    }

    /// Records whether new values may go to the plaintext file. Only a
    /// computer without a keychain can accept it, and a Mac never can.
    pub async fn accept_plaintext(&self, accepted: bool) -> Result<(), CredentialFailure> {
        if accepted && !self.store.allows_plaintext() {
            return Err(CredentialFailure::PlaintextUnsupported);
        }
        if accepted && self.keychain_state().await != KeychainState::Unavailable {
            return Err(CredentialFailure::KeychainPresent);
        }
        if accepted {
            self.query(|db| {
                let now = now_iso8601();
                Ok(db.settings.set(SETTINGS, PLAINTEXT_ACCEPTED, &now)?)
            })
            .await?;
        } else {
            self.query(|db| Ok(db.settings.delete(SETTINGS, PLAINTEXT_ACCEPTED)?))
                .await?;
        }
        self.store.set_plaintext_accepted(accepted);
        Ok(())
    }
}
