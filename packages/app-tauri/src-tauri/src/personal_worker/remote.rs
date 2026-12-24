//! The fixed worker script sent on ssh stdin, and the one-line replies it
//! prints: `ok ...` or `fail <reason>`.

use serde::Serialize;

use super::error::WorkerError;
use super::release::Arch;

pub const SCRIPT: &str = concat!(include_str!("supervise.sh"), include_str!("remote.sh"));

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Prepared {
    pub arch: Arch,
    pub installed: bool,
}

/// What happens to the worker when its server restarts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum AfterReboot {
    Automatic,
    /// An administrator has to run `loginctl enable-linger` for this login.
    NeedsLinger,
    /// The server has no systemd user services this login can use.
    Unsupported,
}

impl AfterReboot {
    fn parse(value: &str) -> Result<Self, WorkerError> {
        match value {
            "automatic" => Ok(Self::Automatic),
            "needs-linger" => Ok(Self::NeedsLinger),
            "unsupported" => Ok(Self::Unsupported),
            _ => Err(unexpected()),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Running {
    pub pid: u32,
    pub port: u16,
    pub release: String,
    pub after_reboot: AfterReboot,
}

/// A project worker's daemon and gateway, both listening.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorkspaceRunning {
    pub port: u16,
    pub gateway_port: u16,
    pub after_reboot: AfterReboot,
}

/// The reason in a `fail` reply, when the script reported one.
pub fn failure_reason(stdout: &str) -> Option<&str> {
    last_line(stdout)?.strip_prefix("fail ")
}

fn last_line(stdout: &str) -> Option<&str> {
    stdout.lines().map(str::trim).rfind(|line| !line.is_empty())
}

fn ok_fields(stdout: &str, version: &str) -> Result<Vec<String>, WorkerError> {
    let line = last_line(stdout).ok_or_else(unexpected)?;
    if let Some(reason) = line.strip_prefix("fail ") {
        return Err(map_failure(reason, version));
    }
    let rest = line.strip_prefix("ok").ok_or_else(unexpected)?;
    Ok(rest.split_whitespace().map(str::to_string).collect())
}

fn unexpected() -> WorkerError {
    WorkerError::Remote("unexpected-reply".into())
}

pub fn map_failure(reason: &str, version: &str) -> WorkerError {
    match reason {
        "root-login" => WorkerError::RootLogin,
        "unsupported-host" => WorkerError::UnsupportedHost,
        "incomplete-release" => WorkerError::IncompleteRelease(version.to_string()),
        "cannot-run" => WorkerError::CannotRun,
        "digest-mismatch" => WorkerError::DigestMismatch,
        "listener-not-owned" => WorkerError::ListenerNotVerified,
        "not-running" => WorkerError::WorkerUnreachable,
        "pairing-failed" => WorkerError::PairingFailed,
        "no-gateway" => WorkerError::NoGateway,
        "newer-release" => WorkerError::NewerRelease,
        reason
            if reason.len() <= 32
                && reason.bytes().all(|b| b.is_ascii_lowercase() || b == b'-') =>
        {
            WorkerError::Remote(reason.to_string())
        }
        _ => unexpected(),
    }
}

pub fn parse_prepared(stdout: &str, version: &str) -> Result<Prepared, WorkerError> {
    match ok_fields(stdout, version)?.as_slice() {
        [arch, state] if state == "installed" || state == "missing" => Ok(Prepared {
            arch: Arch::parse(arch)?,
            installed: state == "installed",
        }),
        _ => Err(unexpected()),
    }
}

pub fn parse_installed(stdout: &str, version: &str) -> Result<(), WorkerError> {
    match ok_fields(stdout, version)?.as_slice() {
        [state] if state == "installed" => Ok(()),
        _ => Err(unexpected()),
    }
}

pub fn parse_running(stdout: &str, version: &str) -> Result<Running, WorkerError> {
    match ok_fields(stdout, version)?.as_slice() {
        [state, pid, port, release, after] if state == "running" || state == "started" => {
            Ok(Running {
                pid: pid.parse().map_err(|_| unexpected())?,
                port: port.parse().map_err(|_| unexpected())?,
                release: release.clone(),
                after_reboot: AfterReboot::parse(after)?,
            })
        }
        _ => Err(unexpected()),
    }
}

pub fn parse_workspace(stdout: &str, version: &str) -> Result<WorkspaceRunning, WorkerError> {
    match ok_fields(stdout, version)?.as_slice() {
        [state, port, gateway, after] if state == "workspace" => Ok(WorkspaceRunning {
            port: port.parse().map_err(|_| unexpected())?,
            gateway_port: gateway.parse().map_err(|_| unexpected())?,
            after_reboot: AfterReboot::parse(after)?,
        }),
        _ => Err(unexpected()),
    }
}

pub fn parse_stopped(stdout: &str, version: &str) -> Result<(), WorkerError> {
    match ok_fields(stdout, version)?.as_slice() {
        [state] if state == "stopped" => Ok(()),
        _ => Err(unexpected()),
    }
}

/// A fresh code from `pair`, minted by the verified worker on the server.
pub fn parse_pairing_code(stdout: &str, version: &str) -> Result<String, WorkerError> {
    match ok_fields(stdout, version)?.as_slice() {
        [state, code]
            if state == "code"
                && code.len() == 6
                && code
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()) =>
        {
            Ok(code.clone())
        }
        _ => Err(WorkerError::PairingFailed),
    }
}

#[cfg(test)]
#[path = "remote_tests.rs"]
mod tests;
