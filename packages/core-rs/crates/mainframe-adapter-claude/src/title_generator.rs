//! One-shot Haiku call over the Claude CLI that turns a first user message into a
//! short chat title. Lives in this crate so the owning adapter generates its own
//! titles (#430).

use crate::events::{StderrLine, classify_stderr};
use mainframe_adapter_api::{AdapterError, finalize_title, title_prompt};
use tokio::process::Command;

/// One-shot Haiku call over the Claude CLI that turns a first message into a short title.
pub async fn generate_claude_title(
    content: &str,
    binary: &str,
    path: &str,
) -> Result<Option<String>, AdapterError> {
    let output = run_small_model(&title_prompt(content), &[], binary, path).await?;
    interpret_output(output, binary)
}

/// The same call for any other short text. It gets no tools: the prompt can quote a whole chat.
pub async fn write_claude_text(
    prompt: &str,
    binary: &str,
    path: &str,
) -> Result<Option<String>, AdapterError> {
    let output = run_small_model(prompt, &["--tools", ""], binary, path).await?;
    let text = stdout_of(output)?.trim().to_owned();
    Ok((!text.is_empty()).then_some(text))
}

async fn run_small_model(
    prompt: &str,
    extra: &[&str],
    binary: &str,
    path: &str,
) -> Result<std::process::Output, AdapterError> {
    let mut command = Command::new(binary);
    command
        .args([
            "-p",
            prompt,
            // Don't persist this throwaway prompt as a resumable session on disk —
            // otherwise it pollutes the CLI's session list (and our external-sessions
            // scan) as a "Generate a short title…" ghost. The CLI's own title gen
            // avoids this by calling the API directly; we shell out, so we opt out here.
            "--no-session-persistence",
            "--output-format",
            "text",
            "--model",
            "claude-haiku-4-5-20251001",
            "--max-turns",
            "1",
        ])
        .args(extra)
        // PATH is threaded explicitly (edition-2024 forbids mutating process env)
        // so packaged builds find `claude`.
        .env("PATH", path)
        .env(
            "CLAUDE_CODE_ENTRYPOINT",
            crate::constants::CLAUDE_ENTRYPOINT,
        )
        .env("NO_COLOR", "1");

    mainframe_runtime::process::run_captured(command, Some(crate::constants::ONE_SHOT_TIMEOUT))
        .await
        .map_err(|error| match error {
            mainframe_runtime::process::ExecError::Timeout => {
                AdapterError::Timeout("claude title generation timed out")
            }
            mainframe_runtime::process::ExecError::Spawn(error)
            | mainframe_runtime::process::ExecError::Io(error) => AdapterError::Spawn {
                what: "title binary",
                binary: binary.to_string(),
                source: error,
            },
            error => AdapterError::Exec(error),
        })
}

fn stdout_of(output: std::process::Output) -> Result<String, AdapterError> {
    if !output.status.success() {
        let status = output
            .status
            .code()
            .map(|code| code.to_string())
            .unwrap_or_else(|| "unknown".to_string());
        let stderr = truncate_output(&output.stderr);
        let stdout = truncate_output(&output.stdout);

        let detail = match (stderr.as_str(), stdout.as_str()) {
            ("", "") => "<no stderr or stdout>".to_string(),
            ("", reason) => format!("stdout: {reason}"),
            (_, "") => stderr,
            (warning, reason) if keep_stdout(warning) => {
                format!("{warning}\nstdout: {reason}")
            }
            _ => stderr,
        };
        return Err(AdapterError::Exited {
            what: "claude title generation",
            detail: format!("{status}: {detail}"),
        });
    }

    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

pub(crate) fn interpret_output(
    output: std::process::Output,
    binary: &str,
) -> Result<Option<String>, AdapterError> {
    let stdout = stdout_of(output)?;
    let stdout = stdout.trim();
    let candidate_chars = stdout.chars().count();
    let title = finalize_title(stdout);
    if title.is_none() {
        tracing::debug!(
            adapter_id = "claude",
            reason = "candidate_rejected",
            binary,
            candidate_chars,
            "title generation skipped"
        );
    }
    Ok(title)
}

fn keep_stdout(stderr: &str) -> bool {
    let mut in_notices = false;
    stderr.lines().any(|line| line.starts_with("Warning:"))
        || stderr.lines().all(|line| {
            !matches!(
                classify_stderr(line, &mut in_notices),
                StderrLine::Diagnostic
            )
        })
}

/// Bounds one CLI output stream to 1024 *characters* (not bytes, so a multibyte
/// code point is never split), appending `…` when the source was longer.
fn truncate_output(raw: &[u8]) -> String {
    let text = String::from_utf8_lossy(raw);
    let text = text.trim();
    let mut truncated: String = text.chars().take(1024).collect();
    if text.chars().count() > 1024 {
        truncated.push('…');
    }
    truncated
}
