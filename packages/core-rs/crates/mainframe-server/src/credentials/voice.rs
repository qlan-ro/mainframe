//! The one voice key. It is stored and approved like any credential, and only
//! voice can read it.

use mainframe_automations::credentials::SecretValue;
use mainframe_db::credentials::{self as records, CredentialRecord};
use mainframe_db::{DatabaseManager, DbError};
use reqwest::Url;

use super::lookup::is_allowed_address;
use super::{CredentialFailure, CredentialService, Refusal};

impl CredentialService {
    /// Whether there is a voice key. It does not open the keychain.
    pub async fn has_voice_key(&self) -> Result<bool, CredentialFailure> {
        self.query(|db| Ok(records::find_voice(db.connection())?.is_some()))
            .await
    }

    pub async fn delete_voice_key(&self) -> Result<(), CredentialFailure> {
        let found = self
            .query(|db| Ok(records::find_voice(db.connection())?))
            .await?;
        let Some(found) = found else {
            return Ok(());
        };
        match self.delete(&found.id).await {
            Ok(_) | Err(CredentialFailure::NotFound) => Ok(()),
            Err(err) => Err(err),
        }
    }

    /// The voice key, for a request to `url`.
    pub async fn voice_key(&self, url: &Url) -> Result<SecretValue, Refusal> {
        let asked = url.clone();
        let found = self
            .query(move |db| Ok(authorize_voice(db, &asked)?))
            .await??;
        let value = self.store.get_value(&found.label).await?;
        let value = value.ok_or(Refusal::Missing)?;
        let asked = url.clone();
        self.query(move |db| {
            let now = authorize_voice(db, &asked)?;
            Ok(match now {
                Ok(now) if now.id == found.id => {
                    records::note_used(db.connection(), &now.id)?;
                    Ok(())
                }
                Ok(_) => Err(Refusal::Missing),
                Err(refusal) => Err(refusal),
            })
        })
        .await??;
        Ok(value)
    }
}

fn authorize_voice(
    db: &DatabaseManager,
    url: &Url,
) -> Result<Result<CredentialRecord, Refusal>, DbError> {
    let found = records::find_voice(db.connection())?;
    Ok(match found {
        None => Err(Refusal::Missing),
        Some(found) if !is_allowed_address(&found, url) => Err(Refusal::WrongHost),
        Some(found) => Ok(found),
    })
}
