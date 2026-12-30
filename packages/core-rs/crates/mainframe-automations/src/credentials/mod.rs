//! Credential storage. `CredentialStore` is the contract every caller depends
//! on. `SecureCredentialStore` is what a daemon runs with: the OS keychain,
//! plus the plaintext file for a computer without one, which takes new values
//! only once the user accepted that. This crate is the only reader of the
//! file, so the on-disk shape is its alone to evolve. Secrets never enter
//! template scope or step I/O.

use std::collections::BTreeMap;
use std::fmt;

use mainframe_types::BoxFuture;
use serde::{Deserialize, Serialize};

mod boot;
#[cfg(any(test, feature = "testkit"))]
pub mod fake_keychain;
mod file_store;
mod keychain;
mod label_index;
mod mask;
mod refreshing;
mod secret;
mod secure_store;

pub use boot::build_credential_store;
#[cfg(any(test, feature = "testkit"))]
pub use boot::{build_for_os, build_with_backend};
pub use file_store::FileCredentialStore;
pub use keychain::KeychainState;
pub(crate) use mask::MASK;
pub use mask::SecretMask;
pub use refreshing::RefreshingCredentialStore;
pub use secret::SecretValue;
pub use secure_store::SecureCredentialStore;

#[cfg(test)]
mod file_renewal_tests;
#[cfg(test)]
mod keychain_tests;
#[cfg(test)]
mod refreshing_tests;
#[cfg(test)]
mod secure_store_tests;

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Credentials {
    pub kind: CredentialKind,
    pub token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra: Option<BTreeMap<String, String>>,
    /// Set only for a GitHub-App-issued token (device flow); absent for a
    /// pasted PAT, which means "never refresh" (`RefreshingCredentialStore`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    /// Epoch ms. Absent alongside `refresh_token` for a pasted PAT.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CredentialKind {
    Token,
}

impl Credentials {
    /// A pasted token: nothing to refresh.
    pub fn token(token: String) -> Self {
        Self {
            kind: CredentialKind::Token,
            token,
            extra: None,
            refresh_token: None,
            expires_at: None,
        }
    }
}

/// Manual Debug: `token`, `extra`, and `refresh_token` are secret material
/// and must not reach logs or error messages.
impl fmt::Debug for Credentials {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Credentials")
            .field("kind", &self.kind)
            .field("token", &"[redacted]")
            .field(
                "extra",
                &self.extra.as_ref().map(|e| {
                    e.keys()
                        .map(|k| (k.as_str(), "[redacted]"))
                        .collect::<BTreeMap<_, _>>()
                }),
            )
            .field(
                "refresh_token",
                &self.refresh_token.as_ref().map(|_| "[redacted]"),
            )
            .field("expires_at", &self.expires_at)
            .finish()
    }
}

/// No variant may carry stored bytes: these texts reach logs and responses.
#[derive(Debug, thiserror::Error)]
pub enum CredentialError {
    #[error("credential file recovery failed; restore the file and reload before writing")]
    RecoveryRequired,
    #[error("credential store write failed: {0}")]
    Io(#[from] std::io::Error),
    #[error("credential store serialization failed: {0}")]
    Json(#[from] serde_json::Error),
    #[error("the system keychain is locked; unlock it and try again")]
    Locked,
    /// The call goes on in the background, so a write may still land.
    #[error("the system keychain did not answer; unlock it and try again")]
    Unanswered,
    #[error("the system keychain is not available")]
    Unavailable,
    #[error("the system keychain still holds the entry; try deleting it again")]
    NotDeleted,
    #[error(
        "the value in the plain file is deleted, but the keychain may still hold an older value: \
         {0}"
    )]
    OlderValueRemains(Box<CredentialError>),
    #[error("the system keychain refused the entry: {0}")]
    Keychain(String),
    #[error(
        "this computer has no system keychain; accept storing credentials in a plain file first"
    )]
    PlaintextNotAccepted,
    #[error("the stored credential '{0}' cannot be read; delete it and save it again")]
    Malformed(String),
    #[error("'{0}' is reserved")]
    Reserved(String),
    /// A `RefreshingCredentialStore` couldn't renew an expired GitHub-App
    /// token — surfaced verbatim as a step failure (contract: matches the
    /// `credential '<label>' not found` naming style).
    #[error(
        "credential '{label}' expired and refresh failed: {reason} — reconnect GitHub in Settings"
    )]
    RefreshFailed { label: String, reason: String },
}

impl CredentialError {
    /// The stable code clients branch on.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Locked | Self::Unanswered => "keychain_locked",
            Self::NotDeleted => "keychain_delete_failed",
            Self::OlderValueRemains(keychain) => keychain.code(),
            Self::Unavailable => "keychain_unavailable",
            Self::PlaintextNotAccepted => "plaintext_not_accepted",
            Self::RecoveryRequired
            | Self::Io(_)
            | Self::Json(_)
            | Self::Keychain(_)
            | Self::Malformed(_)
            | Self::Reserved(_)
            | Self::RefreshFailed { .. } => "storage_failed",
        }
    }
}

pub trait CredentialStore: Send + Sync {
    /// `Ok(None)` only when nothing is stored under `label`. A keychain that
    /// cannot be read is an error.
    fn get<'a>(
        &'a self,
        label: &'a str,
    ) -> BoxFuture<'a, Result<Option<Credentials>, CredentialError>>;
    fn set<'a>(
        &'a self,
        label: &'a str,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<(), CredentialError>>;
    /// Whether `renew` could save now. Asked before the issuer rotates a
    /// token, because the old one is dead afterwards.
    fn check_renewable<'a>(
        &'a self,
        _label: &'a str,
    ) -> BoxFuture<'a, Result<(), CredentialError>> {
        Box::pin(async { Ok(()) })
    }
    /// Stores a token the issuer rotated, in one step with checking that
    /// `label` still holds `previous`; `false` when it was deleted or replaced
    /// meanwhile. An entry in the plaintext file may be rewritten there.
    fn renew<'a>(
        &'a self,
        label: &'a str,
        previous: &'a Credentials,
        creds: Credentials,
    ) -> BoxFuture<'a, Result<bool, CredentialError>>;
    fn delete<'a>(&'a self, label: &'a str) -> BoxFuture<'a, Result<(), CredentialError>>;
    fn labels(&self) -> BoxFuture<'_, Vec<String>>;
    /// Records that a value read with `get` is about to be sent.
    fn note_used<'a>(&'a self, _label: &'a str) -> BoxFuture<'a, ()> {
        Box::pin(async {})
    }
}

/// A serde error without its message: serde quotes the offending value, and
/// in these files that value can be a token.
pub(crate) fn redacted_json_error(err: &serde_json::Error) -> String {
    format!(
        "{:?} error at line {} column {}",
        err.classify(),
        err.line(),
        err.column()
    )
}
