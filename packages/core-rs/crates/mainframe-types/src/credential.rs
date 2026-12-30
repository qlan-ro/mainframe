//! Named credentials agents may use without seeing the value, and the grants
//! that let them. No type here carries a value.

use serde::{Deserialize, Serialize};

pub const MAX_CREDENTIAL_NAME_CHARS: usize = 80;
pub const MAX_CREDENTIAL_HOSTS: usize = 20;

/// Who may use a credential. It never changes after creation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CredentialPurpose {
    Agent,
    Automation,
    Voice,
}

impl CredentialPurpose {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Agent => "agent",
            Self::Automation => "automation",
            Self::Voice => "voice",
        }
    }
}

/// `Read` covers GET and HEAD.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CredentialAccess {
    Read,
    ReadWrite,
}

impl CredentialAccess {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Read => "read",
            Self::ReadWrite => "read_write",
        }
    }

    #[must_use]
    pub fn allows_method(self, method: &str) -> bool {
        self == Self::ReadWrite || matches!(method, "GET" | "HEAD")
    }

    /// Whether everything `other` permits is permitted here too.
    #[must_use]
    pub fn includes(self, other: Self) -> bool {
        self == Self::ReadWrite || other == Self::Read
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CredentialStorage {
    Keychain,
    Plaintext,
}

impl CredentialStorage {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Keychain => "keychain",
            Self::Plaintext => "plaintext",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Credential {
    pub id: String,
    pub name: String,
    pub purpose: CredentialPurpose,
    /// Empty for an automation credential, whose steps choose the address.
    pub hosts: Vec<String>,
    pub access: CredentialAccess,
    pub stored_in: CredentialStorage,
    pub created_at: String,
    pub updated_at: String,
    pub last_used_at: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GranteeKind {
    EverySession,
    Project,
    Bot,
}

impl GranteeKind {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::EverySession => "every_session",
            Self::Project => "project",
            Self::Bot => "bot",
        }
    }
}

/// `Once` and `Chat` name one chat. `Always` is for a bot or every session.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GrantDuration {
    Once,
    Chat,
    Always,
}

impl GrantDuration {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Once => "once",
            Self::Chat => "chat",
            Self::Always => "always",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Grantee {
    pub kind: GranteeKind,
    pub id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialGrant {
    pub id: String,
    pub credential_id: String,
    pub grantee: Grantee,
    pub access: CredentialAccess,
    pub duration: GrantDuration,
    pub chat_id: Option<String>,
    pub created_at: String,
}

/// `Plaintext`: there is no keychain here and the user accepted the file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageState {
    Keychain,
    Locked,
    Unavailable,
    Plaintext,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SigningKey {
    /// Lowercase hex SHA-256 of the raw public key.
    pub key_id: String,
    pub registered_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialStatus {
    /// The stable id of this computer's daemon, as approvals name it.
    pub worker_id: String,
    pub storage: StorageState,
    /// Whether the user can accept the plaintext file here; never on a Mac.
    pub plaintext_allowed: bool,
    /// Credentials whose value sits in the plaintext file.
    pub plaintext_entries: usize,
    pub signing_key: Option<SigningKey>,
}
