//! Resolves the logged-in Codex account identity: `account/read`'s email first,
//! then the owner Codex home's `auth.json` `tokens.account_id`, then a synthetic
//! `apiKey`/`bedrock` bucket for keyless auth. A transient RPC or file-read
//! failure yields `CODEX_IDENTITY_TRANSIENT` so a momentary hiccup never flips a
//! healthy gauge to the wrong account.

use std::future::Future;
use std::path::PathBuf;
use std::pin::Pin;

use mainframe_adapter_api::AdapterError;
use serde::Deserialize;

use crate::types::Account;

/// No account and no fallback identified it -> a fixed synthetic bucket (carries no quota anyway).
pub const CODEX_IDENTITY_UNKNOWN: &str = "unknown";
const CODEX_IDENTITY_API_KEY: &str = "apiKey";
const CODEX_IDENTITY_BEDROCK: &str = "bedrock";
/// A transient read failure (RPC error, locked/unreadable auth.json) -> reuse the last-known identity.
pub const CODEX_IDENTITY_TRANSIENT: &str = "transient:identity-read-failed";

#[derive(Debug, Deserialize)]
pub(crate) struct CodexAuthFile {
    tokens: Option<AuthTokens>,
}

#[derive(Debug, Deserialize)]
struct AuthTokens {
    account_id: Option<String>,
}

/// Also reused by `quota_pull` as the `readAccount` seam over a live app-server connection.
pub type ReadAccount = dyn Fn() -> Pin<Box<dyn Future<Output = Result<Option<Account>, AdapterError>> + Send>>
    + Send
    + Sync;
pub(crate) type ReadAuthFile = dyn Fn() -> Pin<Box<dyn Future<Output = Result<Option<CodexAuthFile>, AdapterError>> + Send>>
    + Send
    + Sync;

/// Injected dependencies so tests need no real app-server connection or filesystem read.
pub(crate) struct ReadCodexAccountIdentityDeps<'a> {
    /// `account/read` over the app-server connection already in use for the quota pull.
    pub read_account: &'a ReadAccount,
    /// Plaintext fallback when the account has no usable email. `None` reads the
    /// owner Codex home's `auth.json`.
    pub read_auth_file: Option<&'a ReadAuthFile>,
}

pub(crate) async fn read_codex_account_identity(deps: ReadCodexAccountIdentityDeps<'_>) -> String {
    let account = match (deps.read_account)().await {
        Ok(account) => account,
        Err(err) => {
            tracing::warn!(error = %err, "codex account/read failed; identity transient");
            return CODEX_IDENTITY_TRANSIENT.to_string();
        }
    };

    if let Some(Account::Chatgpt {
        email: Some(email), ..
    }) = &account
        && !email.is_empty()
    {
        return email.clone();
    }

    let auth_file = match deps.read_auth_file {
        Some(read_auth_file) => read_auth_file().await,
        None => read_owner_auth_file(crate::home::owner_home()).await,
    };
    let auth_file = match auth_file {
        Ok(auth_file) => auth_file,
        Err(err) => {
            tracing::warn!(error = %err, "codex auth.json unreadable; identity transient");
            return CODEX_IDENTITY_TRANSIENT.to_string();
        }
    };

    let account_id = auth_file.and_then(|f| f.tokens).and_then(|t| t.account_id);
    if let Some(account_id) = account_id
        && !account_id.is_empty()
    {
        return account_id;
    }

    synthetic_bucket(account.as_ref())
}

/// Identity-resolver entry (#268 F2): resolve the Codex account identity from the
/// cheap owner `auth.json` fallback, without opening an app-server connection.
/// `account/read` is reported absent so the email fast-path is skipped and the
/// disk `account_id`/synthetic bucket decides. Returns the transient sentinel on an
/// unreadable auth file so the caller reuses last-known.
pub async fn read_codex_account_identity_from_disk() -> String {
    identity_from_owner_home(crate::home::owner_home()).await
}

async fn identity_from_owner_home(owner: Option<PathBuf>) -> String {
    let read_account: Box<ReadAccount> = Box::new(|| Box::pin(async { Ok(None) }));
    let read_auth_file: Box<ReadAuthFile> =
        Box::new(move || Box::pin(read_owner_auth_file(owner.clone())));
    read_codex_account_identity(ReadCodexAccountIdentityDeps {
        read_account: &read_account,
        read_auth_file: Some(&read_auth_file),
    })
    .await
}

fn synthetic_bucket(account: Option<&Account>) -> String {
    match account {
        Some(Account::ApiKey) => CODEX_IDENTITY_API_KEY.to_string(),
        Some(Account::AmazonBedrock { .. }) => CODEX_IDENTITY_BEDROCK.to_string(),
        Some(Account::Chatgpt { .. }) => {
            tracing::info!("nothing names the ChatGPT account; identity transient");
            CODEX_IDENTITY_TRANSIENT.to_string()
        }
        None => {
            tracing::info!("no account; identity unknown");
            CODEX_IDENTITY_UNKNOWN.to_string()
        }
    }
}

/// Whether `identity` stands for a sign-in without a plan, or for none at all.
pub(crate) fn is_without_plan(identity: &str) -> bool {
    matches!(
        identity,
        CODEX_IDENTITY_API_KEY | CODEX_IDENTITY_BEDROCK | CODEX_IDENTITY_UNKNOWN
    )
}

/// ENOENT (no auth.json) is not a failure — it just yields no account-id fallback.
async fn read_owner_auth_file(
    owner: Option<PathBuf>,
) -> Result<Option<CodexAuthFile>, AdapterError> {
    let Some(path) = owner.map(|home| home.join("auth.json")) else {
        return Ok(None);
    };
    let raw = match tokio::fs::read_to_string(path).await {
        Ok(raw) => raw,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(AdapterError::from(err)),
    };
    let parsed: CodexAuthFile = serde_json::from_str(&raw).map_err(AdapterError::from)?;
    Ok(Some(parsed))
}

#[cfg(test)]
#[path = "quota_identity_tests.rs"]
mod tests;
