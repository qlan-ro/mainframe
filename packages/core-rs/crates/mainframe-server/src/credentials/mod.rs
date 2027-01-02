//! Credentials agents may use without seeing the value. An agent with a shell
//! can call the same API as the app, so whatever widens access waits for a
//! decision the Mac app signs. `docs/projects/CREDENTIALS.md` is the contract.

use std::sync::{Arc, OnceLock};

use mainframe_automations::credentials::{
    CredentialError, CredentialStore, SecretMask, SecureCredentialStore,
};
use mainframe_db::credentials::{self as records, CredentialRecord};
use mainframe_db::{DatabaseManager, DbError, credential_grants};
use mainframe_types::credential::{
    Credential, CredentialGrant, CredentialPurpose, CredentialStorage,
};
use mainframe_types::ids::is_safe_identifier;

use crate::db::Db;

mod agents;
mod attention;
mod automation_view;
mod canonical;
mod change;
mod decide;
mod env_keys;
mod failure;
mod fields;
mod key;
mod lookup;
mod origin;
mod pending;
mod record;
mod rules;
mod storage;
mod text;
mod transport;
mod voice;

pub(crate) use agents::AgentCall;
pub(crate) use attention::ChatAttention;
pub use canonical::approval_bytes;
pub use change::Change;
pub use decide::{Applied, Approval, SentValue};
pub(crate) use env_keys::{EnvKeyFailure, EnvKeyRequest};
pub use failure::CredentialFailure;
pub(crate) use failure::storage_status;
pub use fields::{
    Action, CheckedCredential, CheckedFields, CheckedGrant, ValueSender, ValueSource,
};
pub use lookup::{Lookup, Refusal};
pub(crate) use origin::check_native;
pub use pending::PendingRequest;
pub(crate) use pending::Standing;
pub(crate) use transport::is_private_transport;

#[cfg(test)]
mod agents_tests;
#[cfg(test)]
mod canonical_tests;
#[cfg(test)]
mod decide_tests;
#[cfg(test)]
mod grant_tests;
#[cfg(test)]
mod key_tests;
#[cfg(test)]
mod lookup_tests;
#[cfg(test)]
mod recheck_tests;
#[cfg(test)]
mod sender_tests;
#[cfg(test)]
mod storage_tests;
#[cfg(test)]
pub(crate) mod test_support;

/// The credential store's slots for values this service manages. The colon
/// keeps them apart from the labels automations may name.
const LABEL_PREFIX: &str = "credential:";

pub struct CredentialService {
    db: Db,
    store: Arc<SecureCredentialStore>,
    pending: Arc<pending::PendingRequests>,
    env_keys: env_keys::EnvKeys,
    attention: OnceLock<Arc<dyn ChatAttention>>,
    /// One change at a time, so a value and its row never come from two.
    changes: tokio::sync::Mutex<()>,
}

impl CredentialService {
    /// Applies a signing key reset and the recorded plaintext choice, and
    /// records the automation labels the store already holds.
    pub async fn start(
        db: Db,
        store: Arc<SecureCredentialStore>,
        data_dir: &std::path::Path,
    ) -> Arc<Self> {
        key::reset_if_asked(&db, data_dir).await;
        storage::restore_acceptance(&db, &store).await;
        let mut labels = store.labels().await;
        labels.retain(|label| is_safe_identifier(label));
        let synced = db
            .call(move |db| records::sync_automation_labels(db.connection(), &labels))
            .await;
        if let Err(err) = synced {
            tracing::error!(error = %err, "credential records could not be updated");
        }
        Arc::new(Self {
            db,
            store,
            pending: Arc::default(),
            env_keys: env_keys::EnvKeys::default(),
            attention: OnceLock::new(),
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

    /// Takes every stored value out of a text that leaves this computer or is kept.
    pub(crate) async fn mask(&self) -> Result<SecretMask, CredentialError> {
        SecretMask::of_store(self.store.as_ref()).await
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

    /// Removes the value first: while the keychain is locked the credential
    /// stays listed, instead of leaving a secret nobody can see behind.
    pub async fn delete(&self, id: &str) -> Result<CredentialPurpose, CredentialFailure> {
        let _turn = self.changes.lock().await;
        let key = id.to_string();
        let found = self
            .query(move |db| {
                records::find(db.connection(), &key)?.ok_or(CredentialFailure::NotFound)
            })
            .await?;
        self.store.delete(&found.label).await?;
        let purpose = found.purpose;
        self.query(move |db| Ok(records::delete(db.connection(), &found.id)?))
            .await?;
        self.settle_removed(id);
        Ok(purpose)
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
