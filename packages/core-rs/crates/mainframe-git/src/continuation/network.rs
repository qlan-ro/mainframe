//! Git over the network with this worker's own sign-in: its credential
//! helpers and SSH agent, never a prompt. Used to refresh a clone and to make one.

use std::path::Path;
use std::process::Stdio;
use std::time::Duration;

use mainframe_runtime::process::{Signal, Target, signal, terminate};
use mainframe_types::session_move::{GitRemoteFailure, MoveFetch, MoveFetchStatus};
use tokio::io::AsyncReadExt;
use tokio::process::{Child, Command};

use super::ContinuationResult;
use super::exec::MoveGit;
use super::repo::{Scratch, inspect};

/// Clients wait two minutes for the whole step, and this is its first part.
const FETCH_TIMEOUT: Duration = Duration::from_secs(60);
const BATCH_SSH: &str = "ssh -oBatchMode=yes -oServerAliveInterval=15";

/// Variables that could point git at another repository. The ones that carry
/// this worker's sign-in, such as `GIT_SSH_COMMAND`, stay.
const REPOSITORY_VARS: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_COMMON_DIR",
    "GIT_NAMESPACE",
    "LANGUAGE",
];

/// How this worker reaches Git remotes. `config` adds `key=value` settings.
#[derive(Debug, Clone, Default)]
pub struct GitNetwork {
    config: Vec<String>,
}

impl GitNetwork {
    #[must_use]
    pub fn with_config(config: Vec<String>) -> Self {
        Self { config }
    }

    pub(super) async fn command(&self, cwd: &Path, hooks: &Path, settings: &[&str]) -> Command {
        let mut hooks_setting = std::ffi::OsString::from("core.hooksPath=");
        hooks_setting.push(hooks);
        let mut cmd = Command::new("git");
        for var in REPOSITORY_VARS {
            cmd.env_remove(var);
        }
        cmd.current_dir(cwd)
            .env("LC_ALL", "C")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GCM_INTERACTIVE", "never")
            .arg("-c")
            .arg(hooks_setting);
        for setting in NETWORK_CONFIG
            .iter()
            .chain(settings)
            .copied()
            .chain(self.config.iter().map(String::as_str))
        {
            cmd.args(["-c", setting]);
        }
        if !self.uses_own_ssh(cwd).await {
            cmd.env("GIT_SSH_COMMAND", BATCH_SSH);
        }
        cmd.process_group(0)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        cmd
    }

    /// Replacing a configured SSH command would break that worker's sign-in.
    async fn uses_own_ssh(&self, cwd: &Path) -> bool {
        const SETTING: &str = "core.sshCommand";
        let configured = ["GIT_SSH", "GIT_SSH_COMMAND"]
            .iter()
            .any(|name| std::env::var_os(name).is_some())
            || self.config.iter().any(|entry| entry.starts_with(SETTING));
        configured
            || MoveGit::new(cwd, &cwd.join("no-hooks"))
                .text(&["config", "--get", SETTING])
                .await
                .is_ok()
    }
}

const NETWORK_CONFIG: &[&str] = &[
    "core.fsmonitor=false",
    "gc.auto=0",
    "maintenance.auto=false",
    "http.lowSpeedLimit=1000",
    "http.lowSpeedTime=60",
];

const STOP_GRACE: Duration = Duration::from_secs(5);
/// Enough of git's stderr to classify a failure.
const TAIL_BYTES: usize = 8 * 1024;

pub(super) enum Finished {
    Succeeded,
    Failed(GitRemoteFailure),
    Stopped,
}

/// Runs `cmd` until it exits or `stop` resolves, passing each line of stderr,
/// progress redraws included, to `on_line`. Nothing it started outlives it.
pub(super) async fn run(
    mut cmd: Command,
    stop: impl Future<Output = ()>,
    mut on_line: impl FnMut(&str),
) -> std::io::Result<Finished> {
    let mut child = cmd.spawn()?;
    let mut tail = String::new();
    let exited = tokio::select! {
        status = follow(&mut child, &mut tail, &mut on_line) => Some(status?),
        () = stop => None,
    };
    match exited {
        Some(status) if status.success() => Ok(Finished::Succeeded),
        Some(_) => Ok(Finished::Failed(classify(&tail))),
        None => {
            stop_group(&mut child).await?;
            Ok(Finished::Stopped)
        }
    }
}

async fn follow(
    child: &mut Child,
    tail: &mut String,
    on_line: &mut impl FnMut(&str),
) -> std::io::Result<std::process::ExitStatus> {
    if let Some(mut stderr) = child.stderr.take() {
        let mut chunk = vec![0; 4096];
        let mut line = Vec::new();
        loop {
            let read = stderr.read(&mut chunk).await?;
            if read == 0 {
                break;
            }
            for byte in &chunk[..read] {
                if matches!(byte, b'\r' | b'\n') || line.len() == TAIL_BYTES {
                    let text = String::from_utf8_lossy(&line);
                    on_line(&text);
                    if *byte == b'\n' {
                        keep_tail(tail, &text);
                    }
                    line.clear();
                } else {
                    line.push(*byte);
                }
            }
        }
        keep_tail(tail, &String::from_utf8_lossy(&line));
    }
    child.wait().await
}

fn keep_tail(tail: &mut String, line: &str) {
    if tail.len() + line.len() > TAIL_BYTES {
        tail.clear();
    }
    tail.push_str(line);
    tail.push('\n');
}

/// Git's transport helpers share its group, so they stop with it.
async fn stop_group(child: &mut Child) -> std::io::Result<()> {
    let Some(pid) = child.id() else {
        return Ok(());
    };
    terminate(Target::Group(pid), STOP_GRACE, async {
        /* expected */
        let _ = child.wait().await;
    })
    .await?;
    signal(Target::Group(pid), Signal::Kill)?;
    Ok(())
}

/// Sorts git's stderr into what the member can act on. The text itself stays
/// here, because it can quote an address with credentials.
pub(super) fn classify(stderr: &str) -> GitRemoteFailure {
    const NO_ACCESS: &[&str] = &[
        "authentication failed",
        "could not read username",
        "could not read password",
        "permission denied",
        "repository not found",
        "does not appear to be a git repository",
        "host key verification failed",
        "access denied",
        "returned error: 401",
        "returned error: 403",
        "returned error: 404",
    ];
    const OFFLINE: &[&str] = &[
        "could not resolve",
        "couldn't connect",
        "could not connect",
        "failed to connect",
        "connection refused",
        "connection timed out",
        "operation timed out",
        "operation too slow",
        "network is unreachable",
        "no route to host",
    ];
    let text = stderr.to_ascii_lowercase();
    let holds = |needles: &[&str]| needles.iter().any(|needle| text.contains(needle));
    if holds(OFFLINE) {
        GitRemoteFailure::Offline
    } else if holds(NO_ACCESS) {
        GitRemoteFailure::NoAccess
    } else {
        GitRemoteFailure::Failed
    }
}

/// Updates the remote-tracking branches of the project at `root`, so a review
/// compares against what the remote holds now. A failed fetch is a report,
/// not an error: the clone may already have what the move needs.
pub async fn fetch_destination(root: &Path, network: &GitNetwork) -> ContinuationResult<MoveFetch> {
    let scratch = Scratch::new()?;
    let git = MoveGit::new(root, &scratch.hooks());
    inspect(&git, root).await?;
    if git.text(&["remote"]).await?.trim().is_empty() {
        return Ok(MoveFetch {
            status: MoveFetchStatus::NoRemote,
            reason: None,
        });
    }
    let mut cmd = network.command(root, &scratch.hooks(), &[]).await;
    cmd.args([
        "fetch",
        "--all",
        "--quiet",
        "--no-write-fetch-head",
        "--no-recurse-submodules",
    ]);
    let reason = match run(cmd, tokio::time::sleep(FETCH_TIMEOUT), |_| {}).await {
        Ok(Finished::Succeeded) => None,
        Ok(Finished::Failed(reason)) => Some(reason),
        Ok(Finished::Stopped) => Some(GitRemoteFailure::Offline),
        Err(_) => Some(GitRemoteFailure::Failed),
    };
    if let Some(reason) = reason {
        tracing::warn!(?reason, "fetch before a move failed");
    }
    Ok(MoveFetch {
        status: match reason {
            None => MoveFetchStatus::Updated,
            Some(_) => MoveFetchStatus::Failed,
        },
        reason,
    })
}
