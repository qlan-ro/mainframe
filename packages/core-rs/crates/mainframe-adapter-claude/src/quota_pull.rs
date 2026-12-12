//! Read account identity concurrently with quota, even when usage parses as unknown.

use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use mainframe_adapter_api::AdapterError;
use mainframe_types::adapter::ProviderQuota;
use tokio::process::Command;

use crate::quota_parse::parse_claude_usage;
use crate::trust_store::read_claude_account_identity;

const USAGE_TIMEOUT_MS: u64 = 30_000;

type RunUsage =
    dyn FnOnce(i64) -> Pin<Box<dyn Future<Output = QuotaPullResult> + Send>> + Send + Sync;
type QuotaPullResult = Result<ProviderQuota, AdapterError>;
type ReadIdentity = dyn Fn() -> Pin<Box<dyn Future<Output = String> + Send>> + Send + Sync;

pub struct PullClaudeQuotaDeps<'a> {
    pub run_usage: Box<RunUsage>,
    pub read_identity: Option<&'a ReadIdentity>,
    pub now: i64,
}

pub fn usage_reader(binary: String, path: String) -> Box<RunUsage> {
    Box::new(move |now| Box::pin(async move { read_usage(&binary, &path, now).await }))
}

pub async fn pull_claude_quota(deps: PullClaudeQuotaDeps<'_>) -> QuotaPullResult {
    let identity = async {
        let identity = match deps.read_identity {
            Some(read) => read().await,
            None => read_claude_account_identity(None).await,
        };
        Ok::<_, AdapterError>(identity)
    };
    let (mut quota, account_identity) = tokio::try_join!((deps.run_usage)(deps.now), identity)?;
    quota.account_identity = Some(account_identity);
    Ok(quota)
}

async fn read_usage(binary: &str, path: &str, now: i64) -> QuotaPullResult {
    if let Some(quota) = crate::quota_usage::get_usage(binary, path, now).await {
        return Ok(quota);
    }
    tracing::debug!("Claude structured usage unavailable, falling back to /usage");
    let text = spawn_claude_usage(binary, path).await?;
    Ok(parse_claude_usage(&text, now))
}

/// How much of stderr to surface on a nonzero exit — enough to diagnose without
/// bloating the log line.
const STDERR_SNIPPET_LEN: usize = 500;

async fn spawn_claude_usage(binary: &str, path: &str) -> Result<String, AdapterError> {
    let mut command = Command::new(binary);
    command
        .args([
            "-p",
            "/usage",
            "--no-session-persistence",
            "--output-format",
            "text",
        ])
        // edition-2024 forbids mutating process env; PATH is threaded explicitly
        // so packaged builds find `claude`, mirroring the title-generator spawn.
        .env("PATH", path)
        .env("NO_COLOR", "1");

    let output = mainframe_runtime::process::run_captured(
        command,
        Some(Duration::from_millis(USAGE_TIMEOUT_MS)),
    )
    .await
    .map_err(|error| match error {
        mainframe_runtime::process::ExecError::Timeout => {
            AdapterError::Timeout("claude /usage pull timed out")
        }
        mainframe_runtime::process::ExecError::Spawn(error)
        | mainframe_runtime::process::ExecError::Io(error) => AdapterError::from(error),
        error => AdapterError::Exec(error),
    })?;

    usage_output_to_result(
        output.status.success(),
        output.status.code(),
        &output.stdout,
        &output.stderr,
    )
}

/// Maps a finished `claude -p "/usage"` process to its stdout, or an `Err` on a
/// nonzero exit. Failing (rather than returning empty stdout) is load-bearing: an
/// `Ok("")` parses fail-closed and would ingest as a successful pull, wiping the
/// last-known quota. Returning `Err` routes the manager into keep-last-known
/// backoff instead (#268 F1).
fn usage_output_to_result(
    success: bool,
    code: Option<i32>,
    stdout: &[u8],
    stderr: &[u8],
) -> Result<String, AdapterError> {
    if success {
        return Ok(String::from_utf8_lossy(stdout).into_owned());
    }
    let snippet: String = String::from_utf8_lossy(stderr)
        .trim()
        .chars()
        .take(STDERR_SNIPPET_LEN)
        .collect();
    let code = code.map_or_else(|| "signal".to_string(), |c| c.to_string());
    Err(AdapterError::Exited {
        what: "claude /usage pull",
        detail: format!("code {code}: {snippet}"),
    })
}

#[cfg(test)]
#[path = "quota_pull_tests.rs"]
mod tests;
