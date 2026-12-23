//! The one way to a value. Later packages call [`CredentialService::resolve`]
//! right before they send a request, and never keep what it returns.

use mainframe_automations::credentials::{CredentialError, SecretValue};
use mainframe_db::credentials::{self as records, CredentialRecord};
use mainframe_db::{DatabaseManager, DbError, credential_grants};
use mainframe_types::credential::{CredentialGrant, GrantDuration};
use reqwest::{Method, Url};

use super::{CredentialFailure, CredentialService, rules};

/// One request an agent wants to make. The chat decides who is asking, so
/// `bot_id` and `project_id` have to match what is stored about it.
#[derive(Debug, Clone)]
pub struct Lookup {
    /// The credential's id or name.
    pub credential: String,
    pub chat_id: String,
    pub bot_id: Option<String>,
    pub project_id: String,
    /// The full address the request goes to.
    pub url: Url,
    pub method: Method,
}

/// Why no value is handed out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum Refusal {
    /// No agent credential of that name, or its value is gone.
    #[error("there is no such credential")]
    Missing,
    /// This caller cannot be granted anything: the chat is unknown or not who
    /// it claims to be, or no Mac app is registered to approve.
    #[error("this chat cannot use credentials")]
    NoGrant,
    #[error("the user has to approve this first")]
    NeedsApproval,
    #[error("the credential is not for this address")]
    WrongHost,
    #[error("the credential may only read here")]
    ReadOnly,
    #[error("the keychain is locked")]
    Locked,
    #[error("the credential store cannot be read")]
    Unavailable,
}

impl From<CredentialError> for Refusal {
    fn from(err: CredentialError) -> Self {
        match err {
            CredentialError::Locked | CredentialError::Unanswered => Self::Locked,
            err => {
                tracing::error!(error = %err, "credential value unreadable");
                Self::Unavailable
            }
        }
    }
}

impl From<CredentialFailure> for Refusal {
    fn from(err: CredentialFailure) -> Self {
        tracing::error!(error = %err, "credential records unreadable");
        Self::Unavailable
    }
}

impl CredentialService {
    /// The value for exactly this request. It is used up here when the grant
    /// was for one use.
    pub async fn resolve(&self, lookup: Lookup) -> Result<SecretValue, Refusal> {
        let asked = lookup.clone();
        let (credential, _) = self
            .query(move |db| {
                let found = records::find_for_agent(db.connection(), &asked.credential)?;
                Ok(authorize(db, found, &asked)?)
            })
            .await??;
        let value = self.store.get_value(&credential.label).await?;
        let value = value.ok_or(Refusal::Missing)?;
        // Checked again with the use recorded in the same step: reading the
        // keychain can take as long as a prompt, and a grant removed or used
        // up meanwhile must not count. The id, not the name, says whose value
        // was read.
        self.query(move |db| {
            let found = records::find(db.connection(), &credential.id)?;
            let allowed = authorize(db, found, &lookup)?;
            if let Ok((credential, grant)) = &allowed {
                record_use(db, credential, grant)?;
            }
            Ok(allowed.map(|_| ()))
        })
        .await??;
        Ok(value)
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

fn is_allowed_address(credential: &CredentialRecord, url: &Url) -> bool {
    rules::address(url).is_some_and(|address| credential.hosts.contains(&address))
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

type Allowed = (CredentialRecord, CredentialGrant);

fn authorize(
    db: &DatabaseManager,
    credential: Option<CredentialRecord>,
    asked: &Lookup,
) -> Result<Result<Allowed, Refusal>, DbError> {
    let db = db.connection();
    let Some(credential) = credential else {
        return Ok(Err(Refusal::Missing));
    };
    if !is_allowed_address(&credential, &asked.url) {
        return Ok(Err(Refusal::WrongHost));
    }
    let method = asked.method.as_str();
    if !credential.access.allows_method(method) {
        return Ok(Err(Refusal::ReadOnly));
    }
    let chat = credential_grants::chat_identity(db, &asked.chat_id)?
        .filter(|chat| chat.project_id == asked.project_id && chat.bot_id == asked.bot_id);
    let Some(chat) = chat else {
        return Ok(Err(Refusal::NoGrant));
    };
    let grants = credential_grants::usable_by(db, &credential.id, &chat)?;
    if grants.is_empty() {
        let can_ask = records::signing_key(db)?.is_some();
        return Ok(Err(if can_ask {
            Refusal::NeedsApproval
        } else {
            Refusal::NoGrant
        }));
    }
    let grant = grants
        .into_iter()
        .find(|grant| grant.access.allows_method(method));
    Ok(grant
        .map(|grant| (credential, grant))
        .ok_or(Refusal::ReadOnly))
}

fn record_use(
    db: &DatabaseManager,
    credential: &CredentialRecord,
    grant: &CredentialGrant,
) -> Result<(), DbError> {
    let db = db.connection();
    if grant.duration == GrantDuration::Once {
        credential_grants::delete(db, &credential.id, &grant.id)?;
    }
    records::note_used(db, &credential.id)
}
