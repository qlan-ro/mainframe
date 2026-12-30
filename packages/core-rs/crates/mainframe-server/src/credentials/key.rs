//! The one public key whose signature approves changes.

use std::path::Path;

use super::{CredentialFailure, CredentialService, canonical, records};
use crate::db::Db;

/// A file of this name in the data directory makes the next start forget the
/// key and its grants. Nothing in the API can do that.
const RESET_FILE: &str = "reset-credential-signing-key";

/// The file goes first: if it stayed, every later start would forget the key
/// again.
pub(super) async fn reset_if_asked(db: &Db, data_dir: &Path) {
    match tokio::fs::remove_file(data_dir.join(RESET_FILE)).await {
        Ok(()) => {}
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return,
        Err(err) => {
            tracing::error!(error = %err, "the signing key was not reset: its reset file stays");
            return;
        }
    }
    match db
        .call(|db| records::reset_signing_key(db.connection()))
        .await
    {
        Ok(removed) => tracing::warn!(removed, "credential signing key reset by its file"),
        Err(err) => tracing::error!(error = %err, "the signing key was not reset"),
    }
}

impl CredentialService {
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

    /// The registered public key, when `key_id` names it.
    pub(super) async fn key_named(&self, key_id: &str) -> Result<String, CredentialFailure> {
        let (public_key, _) = self
            .query(|db| records::signing_key(db.connection())?.ok_or(CredentialFailure::KeyMissing))
            .await?;
        if canonical::key_id(&public_key)? != key_id {
            return Err(CredentialFailure::KeyUnknown);
        }
        Ok(public_key)
    }
}
