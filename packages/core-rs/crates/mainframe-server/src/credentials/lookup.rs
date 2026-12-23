//! The one way to a value. Later packages call [`CredentialService::resolve`]
//! right before they send a request, and never keep what it returns.

use mainframe_automations::credentials::{CredentialError, SecretValue};
use mainframe_db::credentials::{self as records, CredentialRecord};
use mainframe_db::{DatabaseManager, DbError, credential_grants};
use mainframe_types::credential::{CredentialGrant, GrantDuration};
use reqwest::Method;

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
    /// The host the request goes to, without scheme, port or path.
    pub host: String,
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
    #[error("the credential is not for this host")]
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
            CredentialError::Locked => Self::Locked,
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
        let (credential, _) = self.query(move |db| Ok(authorize(db, &asked)?)).await??;
        let value = self.store.get_value(&credential.label).await?;
        let value = value.ok_or(Refusal::Missing)?;
        // Checked again with the use recorded in the same step: reading the
        // keychain can take as long as a prompt, and a grant removed or used
        // up meanwhile must not count.
        self.query(move |db| {
            let allowed = authorize(db, &lookup)?;
            if let Ok((credential, grant)) = &allowed {
                record_use(db, credential, grant)?;
            }
            Ok(allowed.map(|_| ()))
        })
        .await??;
        Ok(value)
    }

    /// The voice key, for a request to `host`.
    pub async fn voice_key(&self, host: &str) -> Result<SecretValue, Refusal> {
        let found = self
            .query(|db| Ok(records::find_voice(db.connection())?))
            .await?
            .ok_or(Refusal::Missing)?;
        if !is_allowed_host(&found, host) {
            return Err(Refusal::WrongHost);
        }
        let value = self.store.get_value(&found.label).await?;
        let value = value.ok_or(Refusal::Missing)?;
        self.query(move |db| Ok(records::note_used(db.connection(), &found.id)?))
            .await?;
        Ok(value)
    }
}

fn is_allowed_host(credential: &CredentialRecord, host: &str) -> bool {
    rules::host(host).is_some_and(|host| credential.hosts.contains(&host))
}

type Allowed = (CredentialRecord, CredentialGrant);

fn authorize(db: &DatabaseManager, asked: &Lookup) -> Result<Result<Allowed, Refusal>, DbError> {
    let db = db.connection();
    let Some(credential) = records::find_for_agent(db, &asked.credential)? else {
        return Ok(Err(Refusal::Missing));
    };
    if !is_allowed_host(&credential, &asked.host) {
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
