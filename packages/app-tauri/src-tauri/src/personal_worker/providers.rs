//! AI provider CLIs on a worker: the fixed check and install script,
//! its replies, and the fixed sign-in command a person completes in a terminal.

use serde::{Deserialize, Serialize};

use super::error::WorkerError;
use super::remote::map_failure;
use super::site::Site;

pub const SCRIPT: &str = include_str!("providers.sh");

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Claude,
    Codex,
}

impl Provider {
    pub fn id(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }

    fn parse(id: &str) -> Option<Self> {
        match id {
            "claude" => Some(Self::Claude),
            "codex" => Some(Self::Codex),
            _ => None,
        }
    }

    /// Each CLI's own sign-in for a server without a browser. Both print a link
    /// for the person to open; the CLI stores the result on the server.
    pub fn sign_in_command(self, site: &Site) -> String {
        let login = match self {
            Self::Claude => "claude auth login",
            Self::Codex => "codex login --device-auth",
        };
        let home = match site.project_worker {
            Some(_) => format!("HOME=\"$HOME/{}/home\"; export HOME; ", site.root()),
            None => String::new(),
        };
        format!("/bin/sh -c '{home}PATH=\"$HOME/.local/bin:$PATH\"; export PATH; exec {login}'")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Account {
    SignedIn,
    SignedOut,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderStatus {
    pub provider: Provider,
    pub installed: bool,
    pub version: Option<String>,
    pub account: Account,
}

fn unexpected() -> WorkerError {
    WorkerError::Remote("unexpected-reply".into())
}

fn is_version(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 64
        && text.starts_with(|c: char| c.is_ascii_digit())
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"+-.".contains(&b))
}

fn parse_line(line: &str) -> Result<ProviderStatus, WorkerError> {
    let fields: Vec<&str> = line.split_whitespace().collect();
    let ["provider", id, state, version, account] = fields.as_slice() else {
        return Err(unexpected());
    };
    let provider = Provider::parse(id).ok_or_else(unexpected)?;
    let installed = match *state {
        "installed" => true,
        "missing" => false,
        _ => return Err(unexpected()),
    };
    let account = match (installed, *account) {
        (true, "signed-in") => Account::SignedIn,
        (true, "signed-out") => Account::SignedOut,
        (_, "unknown") => Account::Unknown,
        _ => return Err(unexpected()),
    };
    let version = match *version {
        "-" => None,
        text if installed && is_version(text) => Some(text.to_string()),
        _ => return Err(unexpected()),
    };
    Ok(ProviderStatus {
        provider,
        installed,
        version,
        account,
    })
}

/// Reads `provider …` lines closed by `ok`. Anything else is rejected, so no
/// other remote text reaches the app.
pub fn parse_statuses(stdout: &str) -> Result<Vec<ProviderStatus>, WorkerError> {
    let lines: Vec<&str> = stdout
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    let Some((last, body)) = lines.split_last() else {
        return Err(unexpected());
    };
    if let Some(reason) = last.strip_prefix("fail ") {
        return Err(map_provider_failure(reason));
    }
    if *last != "ok" || body.is_empty() {
        return Err(unexpected());
    }
    body.iter().map(|line| parse_line(line)).collect()
}

pub fn parse_installed(stdout: &str, provider: Provider) -> Result<ProviderStatus, WorkerError> {
    match parse_statuses(stdout)?.as_slice() {
        [status] if status.provider == provider && status.installed => Ok(status.clone()),
        _ => Err(unexpected()),
    }
}

fn map_provider_failure(reason: &str) -> WorkerError {
    match reason {
        "missing-curl" | "missing-shell" => WorkerError::InstallerUnavailable,
        "download-failed" | "install-failed" => WorkerError::ProviderInstallFailed,
        other => map_failure(other, ""),
    }
}

#[cfg(test)]
#[path = "providers_tests.rs"]
mod tests;
