//! Running an upgrade or setup command with its output streamed line by line.

use std::future::Future;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use mainframe_runtime::ResolvedPath;
use mainframe_runtime::process::{ManagedProcess, Signal, Target, signal, spawn_line_pump};

use super::install::CommandSpec;

/// Brew may download and relink for minutes on a slow connection.
pub const UPDATE_TIMEOUT: Duration = Duration::from_secs(600);

/// Receives each stdout/stderr line, ANSI codes already stripped.
pub type OutputSink = Arc<dyn Fn(String) + Send + Sync>;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RunOutcome {
    Exited(Option<i32>),
    SpawnFailed(String),
    TimedOut,
    Cancelled,
}

#[derive(Debug, Clone, Copy)]
pub struct RunLimits {
    pub timeout: Duration,
    /// Standard input stays open and silent, for a command that would take its
    /// end as an answer.
    pub hold_stdin: bool,
}

pub async fn run_update(command: CommandSpec, path: &ResolvedPath, sink: OutputSink) -> RunOutcome {
    let limits = RunLimits {
        timeout: UPDATE_TIMEOUT,
        hold_stdin: false,
    };
    run_streamed(command, path, limits, sink, std::future::pending()).await
}

/// Runs `command` in its own process group. `cancel` and the timeout end the
/// whole group, whatever the command started with it.
pub async fn run_streamed(
    command: CommandSpec,
    path: &ResolvedPath,
    limits: RunLimits,
    sink: OutputSink,
    cancel: impl Future<Output = ()> + Send,
) -> RunOutcome {
    let mut child = match build(&command, path, limits).spawn() {
        Ok(child) => child,
        Err(error) => return RunOutcome::SpawnFailed(error.to_string()),
    };
    let _stdin = child.stdin.take();
    let group = child.id();
    let mut pumps = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        let sink = sink.clone();
        pumps.push(spawn_line_pump(stdout, move |line| sink(strip(&line))));
    }
    if let Some(stderr) = child.stderr.take() {
        let sink = sink.clone();
        pumps.push(spawn_line_pump(stderr, move |line| sink(strip(&line))));
    }
    let process = ManagedProcess::spawn(child, pumps);
    let exit = process.exit();
    let stopped = tokio::select! {
        code = exit.wait() => return RunOutcome::Exited(code),
        () = tokio::time::sleep(limits.timeout) => RunOutcome::TimedOut,
        () = cancel => RunOutcome::Cancelled,
    };
    if let Some(group) = group
        && let Err(error) = signal(Target::Group(group), Signal::Kill)
    {
        tracing::warn!(%error, "could not end a command's process group");
    }
    process.signal(Signal::Kill);
    exit.wait().await;
    stopped
}

fn build(command: &CommandSpec, path: &ResolvedPath, limits: RunLimits) -> tokio::process::Command {
    let mut cmd = tokio::process::Command::new(&command.program);
    cmd.args(&command.args);
    path.apply(&mut cmd);
    cmd.env("NO_COLOR", "1")
        .env("FORCE_COLOR", "0")
        // Brew and npm stay non-interactive with stdin closed; these quiet
        // the hints and prompts they would otherwise print.
        .env("NONINTERACTIVE", "1")
        .env("HOMEBREW_NO_ENV_HINTS", "1")
        .env("npm_config_fund", "false")
        .env("npm_config_audit", "false")
        // Codex's installer asks nothing with this set.
        .env("CODEX_NON_INTERACTIVE", "1")
        .stdin(if limits.hold_stdin {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .kill_on_drop(true);
    cmd
}

fn strip(line: &str) -> String {
    mainframe_runtime::ansi::strip_ansi(line)
        .trim_end_matches('\r')
        .to_string()
}

/// Whether the output reads like the install is owned by someone else or
/// needs administrator rights — npm's `EACCES`, brew's sudo prompt, a
/// root-owned prefix.
pub fn looks_like_permission_failure(output: &str) -> bool {
    const MARKERS: [&str; 6] = [
        "EACCES",
        "EPERM",
        "permission denied",
        "operation not permitted",
        "sudo",
        "not writable",
    ];
    let lower = output.to_lowercase();
    MARKERS
        .iter()
        .any(|marker| lower.contains(&marker.to_lowercase()))
}

#[cfg(test)]
#[path = "run_tests.rs"]
mod tests;
