//! The credential store as automations see it. They name a credential by
//! label, so the slots of agent and voice credentials do not exist here.

use std::sync::Arc;

use mainframe_automations::credentials::{
    CredentialError, CredentialStore, Credentials, SecureCredentialStore,
};
use mainframe_db::credentials as records;
use mainframe_db::{DatabaseManager, DbError};
use mainframe_types::BoxFuture;
use mainframe_types::ids::is_safe_identifier;

use super::LABEL_PREFIX;
use super::storage::follow_acceptance;
use crate::db::Db;

pub(super) struct AutomationView {
    store: Arc<SecureCredentialStore>,
    db: Db,
}

fn is_hidden(label: &str) -> bool {
    label.starts_with(LABEL_PREFIX)
}

impl AutomationView {
    pub(super) fn new(store: Arc<SecureCredentialStore>, db: Db) -> Self {
        Self { store, db }
    }

    /// The value is already stored or gone, so a failed record is only
    /// logged; the next start repairs it. Webhook secrets have no record.
    async fn record(&self, label: &str, write: fn(&DatabaseManager, &str) -> Result<(), DbError>) {
        if !is_safe_identifier(label) {
            return;
        }
        let key = label.to_string();
        let written = self.db.call(move |db| write(db, &key)).await;
        if let Err(err) = written {
            tracing::warn!(label, error = %err, "credential record not updated");
        }
    }
}

impl CredentialStore for AutomationView {
    fn get<'a>(
        &'a self,
        label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>> {
        Box::pin(async move {
            if is_hidden(label) {
                return Ok(None);
            }
            self.store.get(label).await
        })
    }

    fn set<'a>(
        &'a self,
        label: &'a str,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async move {
            if is_hidden(label) {
                return Err(CredentialError::Reserved(label.to_string()));
            }
            let saving = self.store.set(label, creds);
            follow_acceptance(&self.db, &self.store, saving).await?;
            self.record(label, |db, label| {
                records::note_automation_saved(db.connection(), label)
            })
            .await;
            Ok(())
        })
    }

    fn check_renewable<'a>(&'a self, label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>> {
        let check = self.store.check_renewable(label);
        Box::pin(follow_acceptance(&self.db, &self.store, check))
    }

    fn renew<'a>(
        &'a self,
        label: &'a str,
        previous: &'a Credentials,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<bool, CredentialError>> {
        Box::pin(async move {
            if is_hidden(label) {
                return Err(CredentialError::Reserved(label.to_string()));
            }
            self.store.renew(label, previous, creds).await
        })
    }

    fn delete<'a>(&'a self, label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async move {
            if is_hidden(label) {
                return Err(CredentialError::Reserved(label.to_string()));
            }
            self.store.delete(label).await?;
            self.record(label, |db, label| {
                records::delete_automation(db.connection(), label)
            })
            .await;
            Ok(())
        })
    }

    fn labels(&self) -> BoxFuture<'_, Vec<String>> {
        Box::pin(async move {
            let mut labels = self.store.labels().await;
            labels.retain(|label| !is_hidden(label));
            labels
        })
    }

    fn note_used<'a>(&'a self, label: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(self.record(label, |db, label| {
            records::note_automation_used(db.connection(), label)
        }))
    }
}
