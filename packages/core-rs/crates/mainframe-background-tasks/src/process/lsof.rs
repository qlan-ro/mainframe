//! `lsof` probes: which processes hold a file open for writing, and which
//! listen on a TCP port.

use std::collections::HashMap;
use std::os::unix::fs::MetadataExt as _;
use std::process::Output;
use std::time::Duration;

use mainframe_runtime::ResolvedPath;
use mainframe_runtime::process::{ExecError, run_captured};
use tokio::process::Command;

const TIMEOUT: Duration = Duration::from_secs(5);
/// Files per `lsof` run. A run over many files costs the same as a run over
/// one; the limit bounds the retries when one of them makes a run fail.
const BATCH: usize = 64;

/// Each answered file's writer pids; empty when nothing writes it.
pub(crate) type Writers = HashMap<String, Vec<u32>>;

/// The TCP ports each process listens on.
pub(crate) type Listeners = HashMap<u32, Vec<u16>>;

/// Why a probe gave no answer. It never means that a file has no writer.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum LsofError {
    #[error("lsof not installed")]
    NotInstalled,
    #[error("lsof timed out")]
    TimedOut,
    #[error("lsof exited with code {0}")]
    Exited(i32),
    #[error("lsof was killed by a signal")]
    Killed,
    #[error("lsof failed: {0}")]
    Failed(String),
    #[error("spool file is missing")]
    FileMissing,
}

pub(super) async fn writers(path: &ResolvedPath, files: Vec<String>) -> Result<Writers, LsofError> {
    let mut writers = Writers::new();
    let mut failure = None;
    for batch in files.chunks(BATCH) {
        match probe(path, batch).await {
            Ok(found) => writers.extend(found),
            // One file vanishing mid-run fails the whole run.
            Err(LsofError::Exited(_)) if batch.len() > 1 => {
                for file in batch.chunks(1) {
                    match probe(path, file).await {
                        Ok(found) => writers.extend(found),
                        Err(error) => failure = Some(error),
                    }
                }
            }
            Err(error) => failure = Some(error),
        }
    }
    match failure {
        Some(error) if writers.is_empty() => Err(error),
        _ => Ok(writers),
    }
}

/// `lsof` prints each file under its resolved path, so its answers are
/// matched to `files` by inode. Spool files share one directory tree, so an
/// inode names one file.
async fn probe(path: &ResolvedPath, files: &[String]) -> Result<Writers, LsofError> {
    let mut inodes = Vec::with_capacity(files.len());
    for file in files {
        if let Ok(metadata) = tokio::fs::metadata(file).await {
            inodes.push((file, metadata.ino()));
        }
    }
    if inodes.is_empty() {
        return Ok(Writers::new());
    }
    let mut command = Command::new("lsof");
    // `-w` drops warnings about unrelated unreadable mounts, which would
    // otherwise make an empty answer look like a failure.
    command.args(["-w", "-F", "pai", "--"]);
    command.args(inodes.iter().map(|(file, _)| file));
    path.apply(&mut command);
    let stdout = lsof_stdout(run_captured(command, Some(TIMEOUT)).await)?;
    let found = parse_writers(&stdout);
    let answer = inodes.into_iter().map(|(file, inode)| {
        let pids = found.get(&inode).cloned().unwrap_or_default();
        (file.clone(), pids)
    });
    Ok(answer.collect())
}

pub(super) async fn listeners(path: &ResolvedPath) -> Result<Listeners, LsofError> {
    let mut command = Command::new("lsof");
    command.args(["-w", "-nP", "-iTCP", "-sTCP:LISTEN", "-F", "pn"]);
    path.apply(&mut command);
    let stdout = lsof_stdout(run_captured(command, Some(TIMEOUT)).await)?;
    Ok(parse_listeners(&stdout))
}

/// `lsof -F pn` prints a `p` line per process, then `f` and `n` lines per
/// socket, such as `n127.0.0.1:4173` or `n[::1]:4173`.
fn parse_listeners(stdout: &str) -> Listeners {
    let mut listeners = Listeners::new();
    let mut pid: Option<u32> = None;
    for line in stdout.lines() {
        match line.split_at_checked(1) {
            Some(("p", value)) => pid = value.parse().ok(),
            Some(("n", address)) => {
                let port = address
                    .rsplit(':')
                    .next()
                    .and_then(|port| port.parse().ok());
                if let (Some(pid), Some(port)) = (pid, port) {
                    listeners.entry(pid).or_default().push(port);
                }
            }
            _ => {}
        }
    }
    listeners
}

/// lsof exits 1 when no process has one of the files open: an answer, not a
/// failure.
fn lsof_stdout(result: Result<Output, ExecError>) -> Result<String, LsofError> {
    let output = result.map_err(|error| match error {
        ExecError::Spawn(error) if error.kind() == std::io::ErrorKind::NotFound => {
            LsofError::NotInstalled
        }
        ExecError::Timeout => LsofError::TimedOut,
        error => LsofError::Failed(error.to_string()),
    })?;
    match output.status.code() {
        Some(1) if !output.stderr.is_empty() => Err(LsofError::Exited(1)),
        Some(0 | 1) => Ok(String::from_utf8_lossy(&output.stdout).into_owned()),
        Some(code) => Err(LsofError::Exited(code)),
        None => Err(LsofError::Killed),
    }
}

/// Pids by the inode they hold open for writing (`w`) or updating (`u`).
/// `lsof -F pai` prints a `p` line per process, then `f`, `a` and `i` lines
/// per open file.
fn parse_writers(stdout: &str) -> HashMap<u64, Vec<u32>> {
    let mut writers: HashMap<u64, Vec<u32>> = HashMap::new();
    let mut pid: Option<u32> = None;
    let mut writable = false;
    for line in stdout.lines() {
        match line.split_at_checked(1) {
            Some(("p", value)) => {
                pid = value.parse().ok().filter(|&pid| pid > 0);
                writable = false;
            }
            Some(("f", _)) => writable = false,
            Some(("a", mode)) => writable = matches!(mode, "w" | "u"),
            Some(("i", inode)) if writable => {
                if let (Some(pid), Ok(inode)) = (pid, inode.parse()) {
                    let pids = writers.entry(inode).or_default();
                    if !pids.contains(&pid) {
                        pids.push(pid);
                    }
                }
            }
            _ => {}
        }
    }
    writers
}

#[cfg(test)]
#[path = "lsof_tests.rs"]
mod tests;
