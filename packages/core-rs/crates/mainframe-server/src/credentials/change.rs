//! What a request would change, and the checked fields a person approves.

use mainframe_db::credentials::{self as records, CredentialRecord};
use mainframe_db::{DatabaseManager, credential_grants};
use mainframe_types::credential::{
    CredentialAccess, CredentialPurpose, GrantDuration, Grantee, GranteeKind,
};
use serde::{Deserialize, Serialize};

use super::{CredentialFailure, canonical, rules};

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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Create,
    ReplaceValue,
    ChangeRules,
    Grant,
    ReplaceKey,
}

impl Action {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::ReplaceValue => "replace_value",
            Self::ChangeRules => "change_rules",
            Self::Grant => "grant",
            Self::ReplaceKey => "replace_key",
        }
    }
}

/// `Held`: the daemon got the value with the request and keeps it in memory.
/// `WithApproval`: the approval has to bring it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ValueSource {
    None,
    Held,
    WithApproval,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedCredential {
    pub id: String,
    pub name: String,
    pub purpose: CredentialPurpose,
    /// As they are after the change.
    pub hosts: Vec<String>,
    pub access: CredentialAccess,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedGrant {
    pub grantee: Grantee,
    pub grantee_name: String,
    pub access: CredentialAccess,
    pub duration: GrantDuration,
    pub chat_id: Option<String>,
}

/// Exactly what an approval signs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedFields {
    pub action: Action,
    pub credential: Option<CheckedCredential>,
    pub value: ValueSource,
    pub grant: Option<CheckedGrant>,
    pub new_public_key: Option<String>,
}

impl Change {
    pub(super) fn takes_value(&self) -> bool {
        matches!(self, Self::Create { .. } | Self::ReplaceValue { .. })
    }

    /// Checks the change against what is stored now. Running it again when
    /// the approval arrives shows whether anything moved in between. `new_id`
    /// is the id a created credential gets.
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
            action: self.action(),
            credential,
            value,
            grant,
            new_public_key,
        })
    }

    fn action(&self) -> Action {
        match self {
            Self::Create { .. } => Action::Create,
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
                    purpose: *purpose,
                    hosts: rules::hosts(hosts)?,
                    access: *access,
                };
                check_new(db, &new)?;
                new
            }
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
        let grant = CheckedGrant {
            grantee: grantee.clone(),
            grantee_name: credential_grants::grantee_name(db.connection(), grantee)?
                .ok_or(CredentialFailure::InvalidGrant("no such project or bot"))?,
            access: *access,
            duration: *duration,
            chat_id: chat_id.clone(),
        };
        check_grant(db, credential, &grant)?;
        Ok(Some(grant))
    }
}

impl From<CredentialRecord> for CheckedCredential {
    fn from(row: CredentialRecord) -> Self {
        Self {
            id: row.id,
            name: row.name,
            purpose: row.purpose,
            hosts: row.hosts,
            access: row.access,
        }
    }
}

/// A credential this API may change. Automations keep their own routes.
pub(super) fn managed(
    db: &DatabaseManager,
    id: &str,
) -> Result<CredentialRecord, CredentialFailure> {
    let found = records::find(db.connection(), id)?.ok_or(CredentialFailure::NotFound)?;
    if found.purpose == CredentialPurpose::Automation {
        return Err(CredentialFailure::AutomationManaged);
    }
    Ok(found)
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

fn check_grant(
    db: &DatabaseManager,
    credential: &CheckedCredential,
    grant: &CheckedGrant,
) -> Result<(), CredentialFailure> {
    use CredentialFailure::InvalidGrant;
    if credential.purpose != CredentialPurpose::Agent {
        return Err(InvalidGrant("only an agent credential can be granted"));
    }
    if !credential.access.includes(grant.access) {
        return Err(InvalidGrant("the credential is read only"));
    }
    let Some(chat_id) = &grant.chat_id else {
        return match (grant.duration, grant.grantee.kind) {
            (GrantDuration::Always, GranteeKind::Bot) => Ok(()),
            (GrantDuration::Always, GranteeKind::Project) => {
                Err(InvalidGrant("only a bot can keep a credential"))
            }
            _ => Err(InvalidGrant("name the chat it is for")),
        };
    };
    if grant.duration == GrantDuration::Always {
        return Err(InvalidGrant("a lasting grant names no chat"));
    }
    let chat = credential_grants::chat_identity(db.connection(), chat_id)?
        .ok_or(InvalidGrant("no such chat"))?;
    let belongs = match grant.grantee.kind {
        GranteeKind::Project => chat.project_id == grant.grantee.id,
        GranteeKind::Bot => chat.bot_id.as_ref() == Some(&grant.grantee.id),
    };
    if belongs {
        Ok(())
    } else {
        Err(InvalidGrant("the chat belongs to someone else"))
    }
}
