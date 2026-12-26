//! Installing and signing in to a provider CLI on the daemon's own computer
//! (`packages/types/src/provider-setup.ts`). Every change is pushed whole as
//! `provider.setup.updated`; clients replace their copy.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SetupProvider {
    Claude,
    Codex,
}

/// Read from the exit status of the CLI's own check, never from its output.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderAccount {
    SignedIn,
    SignedOut,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProviderSetupStep {
    Install,
    SignIn,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProviderSetupState {
    Running,
    Succeeded,
    Failed,
    Cancelled,
}

/// The step under way, or the last one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderSetupRun {
    pub step: ProviderSetupStep,
    pub state: ProviderSetupState,
    /// The end of what the installer printed; always empty for a sign-in.
    pub output: String,
    /// The page to finish a sign-in on, only while it runs and only in the
    /// list the client on this computer that started it reads.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sign_in_url: Option<String>,
    pub started_at: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finished_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalProviderStatus {
    pub provider: SetupProvider,
    pub installed: bool,
    pub version: Option<String>,
    pub account: ProviderAccount,
    /// Why nothing can be installed or signed in to here.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub blocked: Option<String>,
    /// Display only; the daemon never runs these strings.
    pub install_command: String,
    pub sign_in_command: String,
    pub docs_url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub run: Option<ProviderSetupRun>,
}
