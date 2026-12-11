//! `lsof` probes: which processes hold a file open for writing.

use std::collections::HashMap;
use std::os::unix::fs::MetadataExt as _;
use std::process::Output;
use std::time::Duration;

use mainframe_runtime::ResolvedPath;
use mainframe_runtime::process::{ExecError, run_captured};
use tokio::process::Command;

const TIMEOUT: Duration = Duration::from_secs(5);
/// Files per `lsof` run. One run over many files costs the same as a run over
/// one, so this only keeps the argument list short.
const BATCH: usize = 256;

/// Each probed file's writer pids; empty when nothing writes it.
pub(crate) type Writers = HashMap<String, Vec<u32>>;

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
    for batch in files.chunks(BATCH) {
        probe(path, batch, &mut writers).await?;
    }
    Ok(writers)
}

/// `lsof` prints each file under its resolved path, so its answers are
/// matched to `files` by inode.
async fn probe(
    path: &ResolvedPath,
    files: &[String],
    writers: &mut Writers,
) -> Result<(), LsofError> {
    let mut inodes = Vec::with_capacity(files.len());
    for file in files {
        if let Ok(metadata) = tokio::fs::metadata(file).await {
            inodes.push((file, metadata.ino()));
        }
    }
    if inodes.is_empty() {
        return Ok(());
    }
    let mut command = Command::new("lsof");
    // `-w` drops warnings about unrelated unreadable mounts, which would
    // otherwise make an empty answer look like a failure.
    command.args(["-w", "-F", "pai", "--"]);
    command.args(inodes.iter().map(|(file, _)| file));
    path.apply(&mut command);
    let stdout = lsof_stdout(run_captured(command, Some(TIMEOUT)).await)?;
    let found = parse_writers(&stdout);
    writers.extend(inodes.into_iter().map(|(file, inode)| {
        let pids = found.get(&inode).cloned().unwrap_or_default();
        (file.clone(), pids)
    }));
    Ok(())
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
