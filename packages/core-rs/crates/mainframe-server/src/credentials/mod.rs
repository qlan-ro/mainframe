//! Credentials agents may use without seeing the value. An agent with a shell
//! can call the same API as the app, so whatever widens access waits for a
//! decision the Mac app signs. `docs/projects/CREDENTIALS.md` is the contract.

use std::sync::Arc;

use mainframe_automations::credentials::{CredentialStore, KeychainState, SecureCredentialStore};
use mainframe_db::credentials::{self as records, CredentialRecord};
use mainframe_db::{DatabaseManager, DbError, credential_grants};
use mainframe_types::credential::{
    Credential, CredentialGrant, CredentialPurpose, CredentialStatus, CredentialStorage,
    SigningKey, StorageState,
};
use mainframe_types::ids::is_safe_identifier;
use mainframe_types::time::now_iso8601;

use crate::db::Db;

mod automation_view;
mod canonical;
mod change;
mod decide;
mod failure;
mod lookup;
mod pending;
mod rules;
mod transport;

pub use canonical::approval_bytes;
pub use change::{Action, Change, CheckedCredential, CheckedFields, CheckedGrant, ValueSource};
pub use decide::{Applied, Approval};
pub use failure::CredentialFailure;
pub(crate) use failure::storage_status;
pub use lookup::{Lookup, Refusal};
pub use pending::PendingRequest;
pub(crate) use transport::is_private_transport;

#[cfg(test)]
mod canonical_tests;
#[cfg(test)]
mod decide_tests;
#[cfg(test)]
mod lookup_tests;
#[cfg(test)]
mod storage_tests;
#[cfg(test)]
pub(crate) mod test_support;

/// The credential store's slots for values this service manages. The colon
/// keeps them apart from the labels automations may name.
const LABEL_PREFIX: &str = "credential:";
const SETTINGS: &str = "credentials";
const PLAINTEXT_ACCEPTED: &str = "plaintextAcceptedAt";

pub struct CredentialService {
    db: Db,
    store: Arc<SecureCredentialStore>,
    pending: pending::PendingRequests,
    /// One change at a time, so a value and its row never come from two.
    changes: tokio::sync::Mutex<()>,
}

impl CredentialService {
    /// Applies the recorded plaintext choice to the store, and records the
    /// automation labels it already holds.
    pub async fn start(db: Db, store: Arc<SecureCredentialStore>) -> Arc<Self> {
        let mut labels = store.labels().await;
        labels.retain(|label| is_safe_identifier(label));
        let accepted = db
            .call(move |db| {
                records::sync_automation_labels(db.connection(), &labels)?;
                db.settings.get(SETTINGS, PLAINTEXT_ACCEPTED)
            })
            .await;
        match accepted {
            Ok(accepted) => store.set_plaintext_accepted(accepted.is_some()),
            Err(err) => tracing::error!(error = %err, "credential records could not be read"),
        }
        Arc::new(Self {
            db,
            store,
            pending: pending::PendingRequests::default(),
            changes: tokio::sync::Mutex::default(),
        })
    }

    /// The store as automations, webhooks and the GitHub sync see it.
    pub fn for_automations(&self) -> Arc<dyn CredentialStore> {
        Arc::new(automation_view::AutomationView::new(
            self.store.clone(),
            self.db.clone(),
        ))
    }

    async fn query<T: Send + 'static>(
        &self,
        run: impl FnOnce(&DatabaseManager) -> Result<T, CredentialFailure> + Send + 'static,
    ) -> Result<T, CredentialFailure> {
        self.db.call(move |db| Ok::<_, DbError>(run(db))).await?
    }

    pub async fn list(&self) -> Result<Vec<Credential>, CredentialFailure> {
        let rows = self.query(|db| Ok(records::list(db.connection())?)).await?;
        self.describe(rows).await
    }

    /// What an agent may be told exists: never a voice or automation credential.
    pub async fn list_for_agents(&self) -> Result<Vec<Credential>, CredentialFailure> {
        let mut found = self.list().await?;
        found.retain(|credential| credential.purpose == CredentialPurpose::Agent);
        Ok(found)
    }

    async fn describe(
        &self,
        rows: Vec<CredentialRecord>,
    ) -> Result<Vec<Credential>, CredentialFailure> {
        let plaintext = self.store.plaintext_labels().await;
        let describe = |row: CredentialRecord| Credential {
            stored_in: if plaintext.contains(&row.label) {
                CredentialStorage::Plaintext
            } else {
                CredentialStorage::Keychain
            },
            id: row.id,
            name: row.name,
            purpose: row.purpose,
            hosts: row.hosts,
            access: row.access,
            created_at: row.created_at,
            updated_at: row.updated_at,
            last_used_at: row.last_used_at,
        };
        Ok(rows.into_iter().map(describe).collect())
    }

    async fn describe_one(&self, id: &str) -> Result<Credential, CredentialFailure> {
        let id = id.to_string();
        let row = self
            .query(move |db| {
                records::find(db.connection(), &id)?.ok_or(CredentialFailure::NotFound)
            })
            .await?;
        self.describe(vec![row])
            .await?
            .pop()
            .ok_or(CredentialFailure::NotFound)
    }

    pub async fn status(&self) -> Result<CredentialStatus, CredentialFailure> {
        let storage = match self.store.keychain_state().await {
            KeychainState::Available => StorageState::Keychain,
            KeychainState::Locked => StorageState::Locked,
            KeychainState::Unavailable if self.store.plaintext_accepted() => {
                StorageState::Plaintext
            }
            KeychainState::Unavailable => StorageState::Unavailable,
        };
        let key = self
            .query(|db| Ok(records::signing_key(db.connection())?))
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
            storage,
            plaintext_entries: self.store.plaintext_labels().await.len(),
            signing_key,
        })
    }

    /// Records whether new values may go to the plaintext file. Only a
    /// computer without a keychain can accept it.
    pub async fn accept_plaintext(&self, accepted: bool) -> Result<(), CredentialFailure> {
        if accepted && self.store.keychain_state().await != KeychainState::Unavailable {
            return Err(CredentialFailure::KeychainPresent);
        }
        self.query(move |db| {
            if accepted {
                db.settings
                    .set(SETTINGS, PLAINTEXT_ACCEPTED, &now_iso8601())?;
            } else {
                db.settings.delete(SETTINGS, PLAINTEXT_ACCEPTED)?;
            }
            Ok(())
        })
        .await?;
        self.store.set_plaintext_accepted(accepted);
        Ok(())
    }

    /// Registers the first public key. Repeating the registered one is fine;
    /// another needs a decision signed by it.
    pub async fn register_key(&self, public_key: &str) -> Result<(), CredentialFailure> {
        let key = canonical::public_key(public_key)?;
        self.query(move |db| {
            let db = db.connection();
            if records::register_signing_key(db, &key)?
                || records::signing_key(db)?.is_some_and(|(registered, _)| registered == key)
            {
                return Ok(());
            }
            Err(CredentialFailure::KeyRegistered)
        })
        .await
    }

    pub async fn rename(&self, id: &str, name: &str) -> Result<Credential, CredentialFailure> {
        let _turn = self.changes.lock().await;
        let (key, name) = (id.to_string(), rules::name(name)?);
        self.query(move |db| {
            let found = change::managed(db, &key)?;
            let db = db.connection();
            if found.purpose == CredentialPurpose::Agent
                && records::agent_name_taken(db, &name, &key)?
            {
                return Err(CredentialFailure::NameTaken);
            }
            records::rename(db, &key, &name)?;
            Ok(())
        })
        .await?;
        self.describe_one(id).await
    }

    /// Removes the value first: while the keychain is locked the credential
    /// stays listed, instead of leaving a secret nobody can see behind.
    pub async fn delete(&self, id: &str) -> Result<(), CredentialFailure> {
        let _turn = self.changes.lock().await;
        let key = id.to_string();
        let found = self
            .query(move |db| {
                records::find(db.connection(), &key)?.ok_or(CredentialFailure::NotFound)
            })
            .await?;
        self.store.delete(&found.label).await?;
        self.query(move |db| {
            records::delete(db.connection(), &found.id)?;
            Ok(())
        })
        .await
    }

    pub async fn grants(&self, id: &str) -> Result<Vec<CredentialGrant>, CredentialFailure> {
        let id = id.to_string();
        self.query(move |db| {
            let db = db.connection();
            records::find(db, &id)?.ok_or(CredentialFailure::NotFound)?;
            Ok(credential_grants::list(db, &id)?)
        })
        .await
    }

    pub async fn remove_grant(&self, id: &str, grant: &str) -> Result<(), CredentialFailure> {
        let (id, grant) = (id.to_string(), grant.to_string());
        self.query(move |db| {
            if credential_grants::delete(db.connection(), &id, &grant)? {
                Ok(())
            } else {
                Err(CredentialFailure::GrantNotFound)
            }
        })
        .await
    }
}
