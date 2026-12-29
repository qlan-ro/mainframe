//! The operating-system facts and signals this crate needs: who writes a
//! file, which process a pid names, what it spawned, and stopping it.

use std::io;
use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_runtime::ResolvedPath;
use mainframe_runtime::process::{Signal, inspect};
use mainframe_types::BoxFuture;

#[cfg(test)]
pub(crate) mod fake;
mod lsof;
mod signal;

pub use lsof::LsofError;
pub(crate) use lsof::{Listeners, Writers};
pub(crate) use mainframe_runtime::process::identity::{
    Inspection, InspectionError, ProcessIdentity,
};

pub(crate) trait ProcessOps: Send + Sync {
    /// The pids holding each of `files` open for writing. A file that no
    /// longer exists or could not be probed is left out; `Err` means that no
    /// file got an answer.
    fn writers(&self, files: Vec<String>) -> BoxFuture<'_, Result<Writers, LsofError>>;

    /// Every process listening on a TCP port.
    fn listeners(&self) -> BoxFuture<'_, Result<Listeners, LsofError>>;

    fn inspect(&self, pid: u32) -> Inspection;

    fn children(&self, pid: u32) -> BoxFuture<'_, io::Result<Vec<u32>>>;

    /// Signal exactly the process `identity` names. `Ok(false)` means it has
    /// exited, even if another process has its pid now.
    fn signal(&self, identity: ProcessIdentity, signal: Signal) -> io::Result<bool>;

    fn command_name(&self, pid: u32) -> BoxFuture<'_, String>;

    /// The resolved working directory of `pid`.
    fn cwd(&self, pid: u32) -> BoxFuture<'_, Option<String>>;

    fn is_running(&self, identity: ProcessIdentity) -> Result<bool, InspectionError> {
        let found = self.inspect(identity.pid)?;
        Ok(found.is_some_and(|process| process.identity == identity))
    }
}

/// The pids holding `file` open for writing.
pub(crate) async fn file_writers(
    processes: &dyn ProcessOps,
    file: &str,
) -> Result<Vec<u32>, LsofError> {
    let mut writers = processes.writers(vec![file.to_owned()]).await?;
    writers.remove(file).ok_or(LsofError::FileMissing)
}

pub(crate) struct OsProcesses {
    path: ResolvedPath,
    lsof_missing_warned: AtomicBool,
}

impl OsProcesses {
    pub(crate) fn new(path: ResolvedPath) -> Self {
        Self {
            path,
            lsof_missing_warned: AtomicBool::new(false),
        }
    }
}

impl ProcessOps for OsProcesses {
    fn writers(&self, files: Vec<String>) -> BoxFuture<'_, Result<Writers, LsofError>> {
        Box::pin(async move {
            let writers = lsof::writers(&self.path, files).await;
            if matches!(writers, Err(LsofError::NotInstalled))
                && !self.lsof_missing_warned.swap(true, Ordering::Relaxed)
            {
                tracing::warn!(
                    reason = "lsof_missing",
                    "lsof binary not found; background-task OS fallbacks disabled"
                );
            }
            writers
        })
    }

    fn listeners(&self) -> BoxFuture<'_, Result<Listeners, LsofError>> {
        Box::pin(lsof::listeners(&self.path))
    }

    fn inspect(&self, pid: u32) -> Inspection {
        mainframe_runtime::process::identity::inspect(pid)
    }

    fn children(&self, pid: u32) -> BoxFuture<'_, io::Result<Vec<u32>>> {
        Box::pin(inspect::children(pid, Some(&self.path)))
    }

    fn signal(&self, identity: ProcessIdentity, signal: Signal) -> io::Result<bool> {
        signal::send(self, identity, signal)
    }

    fn command_name(&self, pid: u32) -> BoxFuture<'_, String> {
        Box::pin(async move {
            inspect::command_name(pid, Some(&self.path))
                .await
                .unwrap_or_else(|| "unknown".to_owned())
        })
    }

    fn cwd(&self, pid: u32) -> BoxFuture<'_, Option<String>> {
        Box::pin(inspect::cwd(pid, Some(&self.path)))
    }
}
