//! The checked fields of a request: what a person sees and signs.

use mainframe_db::credentials::CredentialRecord;
use mainframe_types::credential::{
    CredentialAccess, CredentialPurpose, CredentialStorage, GrantDuration, Grantee,
};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Create,
    Rename,
    ReplaceValue,
    ChangeRules,
    Grant,
    ReplaceKey,
}

impl Action {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Rename => "rename",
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

/// The paired device a held value came from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ValueSender {
    pub device_id: String,
    pub device_name: String,
}

/// The credential as it is after the change.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedCredential {
    pub id: String,
    pub name: String,
    /// The name a rename replaces.
    pub previous_name: Option<String>,
    pub purpose: CredentialPurpose,
    pub hosts: Vec<String>,
    pub access: CredentialAccess,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedGrant {
    pub send: Option<String>,
    #[serde(skip)]
    pub(super) target: Option<String>,
    pub grantee: Grantee,
    pub grantee_name: String,
    /// The project the grantee is, or belongs to.
    pub project_id: String,
    pub project_name: String,
    pub access: CredentialAccess,
    pub duration: GrantDuration,
    pub chat_id: Option<String>,
    /// The chat works for another one that delegated a task to it.
    pub delegated: bool,
}

/// Exactly what an approval signs.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckedFields {
    /// The daemon the change is for.
    pub worker_id: String,
    pub action: Action,
    pub credential: Option<CheckedCredential>,
    pub value: ValueSource,
    /// Set for a held value only.
    pub value_from: Option<ValueSender>,
    /// Where the value goes; `None` for a change without one.
    pub storage: Option<CredentialStorage>,
    pub grant: Option<CheckedGrant>,
    pub new_public_key: Option<String>,
}

impl From<CredentialRecord> for CheckedCredential {
    fn from(row: CredentialRecord) -> Self {
        Self {
            id: row.id,
            name: row.name,
            previous_name: None,
            purpose: row.purpose,
            hosts: row.hosts,
            access: row.access,
        }
    }
}

impl CheckedFields {
    pub(super) fn purpose(&self) -> Option<CredentialPurpose> {
        self.credential
            .as_ref()
            .map(|credential| credential.purpose)
    }
}
