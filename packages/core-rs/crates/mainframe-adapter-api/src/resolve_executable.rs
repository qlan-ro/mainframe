//! Resolves an adapter's CLI executable path (configured → detected → fallback).
//! The configured path is read through the `SettingsKv` contract so this crate
//! never depends on `mainframe-db`.

mod gemini;

use std::time::Duration;

use mainframe_runtime::ResolvedPath;
use mainframe_types::settings_kv::SettingsKv;
use serde::{Deserialize, Serialize};

use crate::BoxFuture;
use crate::version::{CliVersion, VERSION_PROBE_TIMEOUT};

/// Result of a spawned child process: whether it exited 0, and its stdout.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RunResult {
    pub ok: bool,
    pub stdout: String,
}

/// Runs a child process to completion. Never fails: a spawn error or a
/// timeout reports `ok: false`.
pub trait Runner: Send + Sync {
    fn run(&self, cmd: String, args: Vec<String>, timeout: Duration) -> BoxFuture<'_, RunResult>;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExecutableSource {
    Config,
    Detected,
    Fallback,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedExecutable {
    pub path: String,
    pub source: ExecutableSource,
    pub valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
}

/// Injected dependencies for resolution.
pub struct ResolverDeps<'a> {
    /// Source of `provider.<adapterId>.executablePath`; never written.
    pub settings: &'a dyn SettingsKv,
    pub run: &'a dyn Runner,
    /// The `PATH` scanned for the bare CLI name when no path is configured.
    pub path: &'a ResolvedPath,
}

/// The production [`Runner`] body: spawn the child and capture its stdout.
///
/// `path` is the boot-resolved login-shell `PATH` (see
/// `mainframe_runtime::ResolvedPath`), so version probes find CLIs installed
/// outside the packaged app's bare `PATH`.
pub async fn default_run(
    cmd: &str,
    args: &[String],
    timeout: Duration,
    path: Option<&str>,
) -> RunResult {
    let mut command = tokio::process::Command::new(cmd);
    command.args(args);
    if let Some(path) = path {
        command.env("PATH", path);
    }
    match mainframe_runtime::process::run_captured(command, Some(timeout)).await {
        Ok(out) => RunResult {
            ok: out.status.success(),
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
        },
        Err(_) => RunResult {
            ok: false,
            stdout: String::new(),
        },
    }
}

async fn probe(path: String, source: ExecutableSource, run: &dyn Runner) -> ResolvedExecutable {
    let r = run
        .run(
            path.clone(),
            vec!["--version".into()],
            VERSION_PROBE_TIMEOUT,
        )
        .await;
    ResolvedExecutable {
        path,
        source,
        valid: r.ok,
        version: if r.ok {
            CliVersion::parse(&r.stdout).map(|v| v.to_string())
        } else {
            None
        },
    }
}

/// First executable named `bare` on `path`, scanned off the executor thread.
async fn find_on_path(path: &ResolvedPath, bare: &str) -> Option<String> {
    let path = path.clone();
    let bare = bare.to_string();
    tokio::task::spawn_blocking(move || path.find(&bare))
        .await
        .ok()
        .flatten()
        .map(|found| found.to_string_lossy().into_owned())
}

pub async fn resolve_adapter_executable(
    adapter_id: &str,
    deps: &ResolverDeps<'_>,
) -> ResolvedExecutable {
    let key = format!("{adapter_id}.executablePath");
    let configured = match deps.settings.get("provider", &key).await {
        Ok(configured) => configured,
        Err(err) => {
            tracing::warn!(error = %err, category = "provider", key, "executable path read failed; detecting instead");
            None
        }
    };
    if let Some(configured) = configured {
        return probe(configured, ExecutableSource::Config, deps.run).await;
    }
    detect(
        adapter_id,
        deps.path,
        deps.run,
        &gemini::locations(adapter_id),
    )
    .await
}

async fn detect(
    adapter_id: &str,
    path: &ResolvedPath,
    run: &dyn Runner,
    roots: &[std::path::PathBuf],
) -> ResolvedExecutable {
    let detected = match find_on_path(path, adapter_id).await {
        Some(abs) => probe(abs, ExecutableSource::Detected, run).await,
        None => ResolvedExecutable {
            path: adapter_id.to_owned(),
            source: ExecutableSource::Fallback,
            valid: false,
            version: None,
        },
    };
    if detected.valid {
        return detected;
    }
    gemini::bundled(roots, run).await.unwrap_or(detected)
}

impl Runner for ResolvedPath {
    fn run(&self, cmd: String, args: Vec<String>, timeout: Duration) -> BoxFuture<'_, RunResult> {
        Box::pin(async move { default_run(&cmd, &args, timeout, Some(self.as_str())).await })
    }
}

/// A session can open before the registry has resolved the provider's executable.
pub async fn default_executable(adapter_id: &str, path: &ResolvedPath) -> String {
    let roots = gemini::locations(adapter_id);
    if roots.is_empty() {
        return adapter_id.to_owned();
    }
    detect(adapter_id, path, path, &roots).await.path
}

#[cfg(test)]
#[path = "resolve_executable_tests.rs"]
mod tests;
