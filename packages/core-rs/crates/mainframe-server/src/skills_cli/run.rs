//! The real [`SkillsCliRunner`] (spawns `skills`/`npx`), ANSI stripping, tail
//! extraction, and the outcome-to-`Result` mapping shared by all four
//! `mod.rs` entry points.

use mainframe_runtime::ansi::strip_ansi;
use std::process::Stdio;
use std::time::Duration;

use mainframe_runtime::ResolvedPath;
use tokio::process::Command;

use super::{BoxFuture, CliOutcome, CommandSpec, SkillsCliError, SkillsCliRunner};

/// Install/uninstall timeout: `npx skills` on a cold `npm` cache can take
/// minutes.
pub const INSTALL_TIMEOUT_MS: u64 = 180_000;
/// Manifest/probe timeout — both are read-only, fast operations.
pub const READ_TIMEOUT_MS: u64 = 60_000;
/// Chars kept from the ANSI-stripped output tail on a failure response.
pub const TAIL_CHARS: usize = 4_000;

const MAX_CAPTURE_BYTES: usize = 256 * 1024;

/// Spawns `skills`/`npx` with the boot-resolved `PATH`, stdin closed, capped
/// output and a timeout — mirrors `mainframe-automations`'s
/// `actions/shell.rs` capture idiom.
pub struct ProcessRunner {
    path: ResolvedPath,
}

impl ProcessRunner {
    #[must_use]
    pub fn new(path: ResolvedPath) -> Self {
        Self { path }
    }
}

impl SkillsCliRunner for ProcessRunner {
    fn run(&self, spec: CommandSpec, timeout_ms: u64) -> BoxFuture<'_, CliOutcome> {
        let path = self.path.as_str().to_string();
        Box::pin(async move { spawn_and_capture(spec, timeout_ms, &path).await })
    }
}

async fn spawn_and_capture(spec: CommandSpec, timeout_ms: u64, path: &str) -> CliOutcome {
    let mut command = Command::new(&spec.program);
    command
        .args(&spec.args)
        .current_dir(&spec.cwd)
        .env("PATH", path)
        .env("NO_COLOR", "1")
        .stdin(Stdio::null());
    match mainframe_runtime::process::run_captured_prefix(
        command,
        Duration::from_millis(timeout_ms),
        MAX_CAPTURE_BYTES + 1,
    )
    .await
    {
        Ok(output) => CliOutcome {
            started: true,
            timed_out: output.timed_out,
            exit_code: output.exit_code,
            stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        },
        Err(error) => {
            tracing::warn!(program = %spec.program, %error, "skills CLI failed to spawn");
            CliOutcome {
                started: false,
                timed_out: false,
                exit_code: None,
                stdout: String::new(),
                stderr: String::new(),
            }
        }
    }
}

/// Last `n` chars of `s`, on a char boundary.
pub fn tail(s: &str, n: usize) -> String {
    let count = s.chars().count();
    if count <= n {
        return s.to_string();
    }
    s.chars().skip(count - n).collect()
}

/// Maps a raw [`CliOutcome`] to `Ok(ansi_stripped_stdout)` on a clean exit, or
/// the failure the wire contract's 502 body needs.
///
/// Success returns stdout alone so a JSON payload survives a chatty stderr;
/// failures keep both streams, since the reason for the failure is usually on
/// stderr and the tail is the only diagnostic the user gets.
pub(crate) fn map_outcome(
    outcome: CliOutcome,
    is_manifest: bool,
) -> Result<String, SkillsCliError> {
    let stdout = strip_ansi(&outcome.stdout);
    if !outcome.started {
        return Err(cli_error(
            "the skills program failed to start",
            &failure_text(&outcome),
            None,
        ));
    }
    if outcome.timed_out {
        return Err(cli_error(
            "the skills program timed out",
            &failure_text(&outcome),
            None,
        ));
    }
    match outcome.exit_code {
        Some(0) if is_manifest && outcome.stdout.len() > MAX_CAPTURE_BYTES => Err(
            SkillsCliError::ManifestDecode(super::manifest::DecodeError::Truncated),
        ),
        Some(0) => Ok(stdout),
        other => Err(cli_error(
            "the skills program failed",
            &failure_text(&outcome),
            other,
        )),
    }
}

fn failure_text(outcome: &CliOutcome) -> String {
    strip_ansi(&format!("{}{}", outcome.stdout, outcome.stderr))
}

fn cli_error(reason: &str, stripped_output: &str, exit_code: Option<i32>) -> SkillsCliError {
    SkillsCliError::Cli {
        reason: reason.to_string(),
        tail: tail(stripped_output, TAIL_CHARS),
        exit_code,
    }
}
