//! What a request would change, checked against what is stored.

use mainframe_db::credential_grants::ChatIdentity;
use mainframe_db::credentials::{self as records, CredentialRecord};
use mainframe_db::{DatabaseManager, credential_grants};
use mainframe_types::credential::{
    CredentialAccess, CredentialPurpose, GrantDuration, Grantee, GranteeKind,
};
use serde::Deserialize;

use super::fields::{Action, CheckedCredential, CheckedFields, CheckedGrant, ValueSource};
use super::{CredentialFailure, canonical, rules, text};

/// A change as asked for. It never holds the value.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(
    tag = "action",
    rename_all = "snake_case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum Change {
    Create {
        name: String,
        purpose: CredentialPurpose,
        hosts: Vec<String>,
        access: CredentialAccess,
    },
    Rename {
        credential_id: String,
        name: String,
    },
    ReplaceValue {
        credential_id: String,
    },
    ChangeRules {
        credential_id: String,
        hosts: Vec<String>,
        access: CredentialAccess,
    },
    Grant {
        credential_id: String,
        grantee: Grantee,
        access: CredentialAccess,
        duration: GrantDuration,
        #[serde(default)]
        chat_id: Option<String>,
    },
    ReplaceKey {
        public_key: String,
    },
}

impl Change {
    pub(crate) fn adds_voice_key(&self) -> bool {
        matches!(
            self,
            Self::Create {
                purpose: CredentialPurpose::Voice,
                ..
            }
        )
    }

    /// The chat a grant is for.
    pub(super) fn chat_id(&self) -> Option<&str> {
        match self {
            Self::Grant { chat_id, .. } => chat_id.as_deref(),
            _ => None,
        }
    }

    pub(super) fn takes_value(&self) -> bool {
        matches!(self, Self::Create { .. } | Self::ReplaceValue { .. })
    }

    /// Checks the change against what is stored now. Running it again when
    /// the approval arrives shows whether anything moved in between. `new_id`
    /// is the id a created credential gets. The caller fills in `storage`
    /// and `value_from`, which the change does not know.
    pub(super) fn check(
        &self,
        db: &DatabaseManager,
        new_id: &str,
        value: ValueSource,
    ) -> Result<CheckedFields, CredentialFailure> {
        let new_public_key = match self {
            Self::ReplaceKey { public_key } => Some(canonical::public_key(public_key)?),
            _ => None,
        };
        let credential = self.credential_after(db, new_id)?;
        let grant = match &credential {
            Some(credential) => self.checked_grant(db, credential)?,
            None => None,
        };
        Ok(CheckedFields {
            worker_id: db.project_bots.consult_origin()?,
            action: self.action(),
            credential,
            value,
            value_from: None,
            storage: None,
            grant,
            new_public_key,
        })
    }

    fn action(&self) -> Action {
        match self {
            Self::Create { .. } => Action::Create,
            Self::Rename { .. } => Action::Rename,
            Self::ReplaceValue { .. } => Action::ReplaceValue,
            Self::ChangeRules { .. } => Action::ChangeRules,
            Self::Grant { .. } => Action::Grant,
            Self::ReplaceKey { .. } => Action::ReplaceKey,
        }
    }

    /// The credential as the change leaves it.
    fn credential_after(
        &self,
        db: &DatabaseManager,
        new_id: &str,
    ) -> Result<Option<CheckedCredential>, CredentialFailure> {
        let credential = match self {
            Self::Create {
                name,
                purpose,
                hosts,
                access,
            } => {
                let new = CheckedCredential {
                    id: new_id.to_string(),
                    name: rules::name(name)?,
                    previous_name: None,
                    purpose: *purpose,
                    hosts: rules::hosts(hosts)?,
                    access: *access,
                };
                check_new(db, &new)?;
                new
            }
            Self::Rename {
                credential_id,
                name,
            } => renamed(db, credential_id, name)?,
            Self::ReplaceValue { credential_id } | Self::Grant { credential_id, .. } => {
                managed(db, credential_id)?.into()
            }
            Self::ChangeRules {
                credential_id,
                hosts,
                access,
            } => CheckedCredential {
                hosts: rules::hosts(hosts)?,
                access: *access,
                ..managed(db, credential_id)?.into()
            },
            Self::ReplaceKey { .. } => return Ok(None),
        };
        Ok(Some(credential))
    }

    fn checked_grant(
        &self,
        db: &DatabaseManager,
        credential: &CheckedCredential,
    ) -> Result<Option<CheckedGrant>, CredentialFailure> {
        let Self::Grant {
            grantee,
            access,
            duration,
            chat_id,
            ..
        } = self
        else {
            return Ok(None);
        };
        let details = credential_grants::grantee_details(db.connection(), grantee)?
            .ok_or(CredentialFailure::InvalidGrant("no such project or bot"))?;
        let chat = match chat_id {
            Some(id) => credential_grants::chat_identity(db.connection(), id)?,
            None => None,
        };
        let grant = CheckedGrant {
            send: None,
            target: None,
            grantee: grantee.clone(),
            grantee_name: text::shown(&details.name, &grantee.id),
            project_name: text::shown(&details.project_name, &details.project_id),
            project_id: details.project_id,
            access: *access,
            duration: *duration,
            chat_id: chat_id.clone(),
            delegated: chat.as_ref().is_some_and(|chat| chat.delegated),
        };
        check_grant(credential, &grant, chat.as_ref())?;
        Ok(Some(grant))
    }
}

/// A credential this API may change. Automations keep their own routes.
fn managed(db: &DatabaseManager, id: &str) -> Result<CredentialRecord, CredentialFailure> {
    let found = records::find(db.connection(), id)?.ok_or(CredentialFailure::NotFound)?;
    if found.purpose == CredentialPurpose::Automation {
        return Err(CredentialFailure::AutomationManaged);
    }
    Ok(found)
}

fn renamed(
    db: &DatabaseManager,
    id: &str,
    name: &str,
) -> Result<CheckedCredential, CredentialFailure> {
    let found = managed(db, id)?;
    let name = rules::name(name)?;
    if found.purpose == CredentialPurpose::Agent
        && records::agent_name_taken(db.connection(), &name, id)?
    {
        return Err(CredentialFailure::NameTaken);
    }
    Ok(CheckedCredential {
        previous_name: Some(found.name.clone()),
        name,
        ..found.into()
    })
}

fn check_new(db: &DatabaseManager, new: &CheckedCredential) -> Result<(), CredentialFailure> {
    let db = db.connection();
    match new.purpose {
        CredentialPurpose::Automation => Err(CredentialFailure::AutomationManaged),
        CredentialPurpose::Voice if records::find_voice(db)?.is_some() => {
            Err(CredentialFailure::VoiceExists)
        }
        CredentialPurpose::Agent if records::agent_name_taken(db, &new.name, &new.id)? => {
            Err(CredentialFailure::NameTaken)
        }
        CredentialPurpose::Voice | CredentialPurpose::Agent => Ok(()),
    }
}

/// Why a chat of a removed bot gets nothing.
pub(super) const BOT_REMOVED: &str =
    "the bot of this chat was removed, so it can no longer use credentials";

fn check_grant(
    credential: &CheckedCredential,
    grant: &CheckedGrant,
    chat: Option<&ChatIdentity>,
) -> Result<(), CredentialFailure> {
    use CredentialFailure::InvalidGrant;
    if credential.purpose != CredentialPurpose::Agent {
        return Err(InvalidGrant("only an agent credential can be granted"));
    }
    if !credential.access.includes(grant.access) {
        return Err(InvalidGrant("the credential is read only"));
    }
    if grant.chat_id.is_none() {
        return match (grant.duration, grant.grantee.kind) {
            (GrantDuration::Always, GranteeKind::Bot) => Ok(()),
            (GrantDuration::Always, GranteeKind::Project) => {
                Err(InvalidGrant("only a bot can keep a credential"))
            }
            _ => Err(InvalidGrant("name the chat it is for")),
        };
    }
    if grant.duration == GrantDuration::Always {
        return Err(InvalidGrant("a lasting grant names no chat"));
    }
    let chat = chat.ok_or(InvalidGrant("no such chat"))?;
    if chat.bot_removed {
        return Err(InvalidGrant(BOT_REMOVED));
    }
    let belongs = match grant.grantee.kind {
        GranteeKind::EverySession => false,
        GranteeKind::Project => chat.project_id == grant.grantee.id,
        GranteeKind::Bot => chat.bot_id.as_ref() == Some(&grant.grantee.id),
    };
    if !belongs {
        return Err(InvalidGrant("the chat belongs to someone else"));
    }
    if grant.grantee.kind == GranteeKind::Project && chat.bot_id.is_some() {
        return Err(InvalidGrant(
            "the chat belongs to a bot, so grant the bot instead",
        ));
    }
    Ok(())
}
