use super::StopResult;
use crate::lsof::LsofError;

const SIGKILL_GRACE: Duration = Duration::from_millis(800);
pub(super) use tree::signal_each;
mod send;
mod tree;
use crate::identity::{InspectionError, ProcessIdentity};
use crate::lsof::lsof_writers;
use mainframe_types::sync::LockExt;
use std::{
    future::Future,
    pin::Pin,
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};

// --- process-signalling seams (tree-kill + `ps -o comm=`) ---

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Signal {
    Sigterm,
    Sigkill,
}

/// A tree signal that did not reach every pid in the tree.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{detail}")]
pub struct TreeKillError {
    /// The root pid itself failed, not only some of its descendants.
    pub root_failed: bool,
    pub detail: String,
}

#[cfg(test)]
type TreeKillFuture = Pin<Box<dyn Future<Output = Result<(), TreeKillError>> + Send>>;
#[cfg(test)]
type TreeKillFn = Arc<dyn Fn(u32, Signal) -> TreeKillFuture + Send + Sync>;
type PsCommFuture = Pin<Box<dyn Future<Output = String> + Send>>;
type PsCommFn = Arc<dyn Fn(u32) -> PsCommFuture + Send + Sync>;

pub struct KillSeam {
    #[cfg(test)]
    tree_kill: Option<TreeKillFn>,
    path: mainframe_runtime::ResolvedPath,
    ps_comm: PsCommFn,
}

pub fn new_seam(path: mainframe_runtime::ResolvedPath) -> Mutex<KillSeam> {
    Mutex::new(KillSeam {
        #[cfg(test)]
        tree_kill: None,
        path: path.clone(),
        ps_comm: Arc::new(move |pid| Box::pin(real_command_for_pid(pid, path.clone()))),
    })
}

fn lock_kill_seam(process: &crate::process::ProcessDeps) -> MutexGuard<'_, KillSeam> {
    process.kill.lock_recover()
}

/// Test-only seam — swap the tree-kill implementation.
#[cfg(test)]
pub(crate) fn set_tree_kill_for_tests(process: &crate::process::ProcessDeps, fn_: TreeKillFn) {
    lock_kill_seam(process).tree_kill = Some(fn_);
}

/// Test-only seam — swap the `ps -o comm=` implementation.
#[cfg(test)]
pub(crate) fn set_ps_comm_for_tests(process: &crate::process::ProcessDeps, fn_: PsCommFn) {
    lock_kill_seam(process).ps_comm = fn_;
}

async fn tree_kill(
    process: &crate::process::ProcessDeps,
    root: &ProcessIdentity,
    kind: Signal,
) -> Result<(), TreeKillError> {
    #[cfg(test)]
    {
        let mock = lock_kill_seam(process).tree_kill.clone();
        if let Some(mock) = mock {
            return mock(root.pid, kind).await;
        }
    }
    let path = lock_kill_seam(process).path.clone();
    let (tree, failures) = verified_tree(process, root, &path).await;
    let outcome = signal_verified(&tree, |identity| send::verified(process, identity, kind)).await;
    combine_tree_errors(outcome, failures)
}

fn combine_tree_errors(
    outcome: Result<(), TreeKillError>,
    mut failures: Vec<String>,
) -> Result<(), TreeKillError> {
    if failures.is_empty() {
        return outcome;
    }
    let root_failed = outcome.err().is_some_and(|error| {
        failures.push(error.detail);
        error.root_failed
    });
    Err(TreeKillError {
        root_failed,
        detail: failures.join("; "),
    })
}

pub(super) async fn signal_verified<'a, F>(
    tree: &'a [ProcessIdentity],
    mut send: impl FnMut(&'a ProcessIdentity) -> F,
) -> Result<(), TreeKillError>
where
    F: Future<Output = std::io::Result<bool>> + Send,
{
    let mut outcomes = Vec::with_capacity(tree.len());
    for (index, identity) in tree.iter().enumerate() {
        let outcome = match send(identity).await {
            Ok(false) if index == 0 => return Ok(()),
            Ok(_) => Ok(()),
            Err(error) if index == 0 => {
                return Err(TreeKillError {
                    root_failed: true,
                    detail: format!("pid {}: {error}", identity.pid),
                });
            }
            Err(error) => Err(error),
        };
        outcomes.push(outcome);
    }
    let pids: Vec<_> = tree.iter().map(|identity| identity.pid).collect();
    let mut outcomes = outcomes.into_iter();
    signal_each(&pids, |_| outcomes.next().unwrap_or(Ok(())))
}

async fn verified_tree(
    process: &crate::process::ProcessDeps,
    root: &ProcessIdentity,
    path: &mainframe_runtime::ResolvedPath,
) -> (Vec<ProcessIdentity>, Vec<String>) {
    use mainframe_runtime::process::inspect;
    let mut tree = vec![root.clone()];
    let mut failures = Vec::new();
    let mut index = 0;
    while let Some(parent) = tree.get(index).cloned() {
        if matches!(process.matches(&parent).await, Ok(true)) {
            let mut children = Vec::new();
            for pid in inspect::children(parent.pid, Some(path)).await {
                match process.inspect(pid).await {
                    Ok(Some(child))
                        if child.parent == parent.pid
                            && !tree.iter().any(|entry| entry.pid == pid) =>
                    {
                        children.push(child.identity);
                    }
                    Err(error) => failures.push(format!("pid {pid}: {error}")),
                    _ => {}
                }
            }
            if matches!(process.matches(&parent).await, Ok(true)) {
                tree.extend(children);
            }
        }
        index += 1;
    }
    (tree, failures)
}

pub(super) async fn sigterm_then_kill(
    process: &crate::process::ProcessDeps,
    identity: &ProcessIdentity,
) -> StopResult {
    let pid = identity.pid;
    if let Some(result) = stop_if_unmatched(process, identity).await {
        return result;
    }
    let term = tree_kill(process, identity, Signal::Sigterm).await.err();
    if let Some(error) = &term {
        tracing::warn!(pid, %error, "SIGTERM failed");
    }
    tokio::time::sleep(SIGKILL_GRACE).await;
    let mut result = match stop_if_unmatched(process, identity).await {
        Some(result) => result,
        None => match tree_kill(process, identity, Signal::Sigkill).await {
            Ok(()) => StopResult {
                ok: true,
                error: None,
            },
            Err(error) => StopResult {
                ok: !error.root_failed,
                error: Some(error.detail),
            },
        },
    };
    if let Some(term) = term {
        result.error = Some(match result.error {
            Some(error) => format!("SIGTERM: {}; SIGKILL: {error}", term.detail),
            None => format!("SIGTERM: {}", term.detail),
        });
    }
    result
}

async fn stop_if_unmatched(
    process: &crate::process::ProcessDeps,
    identity: &ProcessIdentity,
) -> Option<StopResult> {
    match process.matches(identity).await {
        Ok(true) => None,
        Ok(false) => Some(StopResult {
            ok: true,
            error: None,
        }),
        Err(error) => Some(StopResult {
            ok: false,
            error: Some(format!("pid {}: {error}", identity.pid)),
        }),
    }
}

pub(super) async fn command_for_pid(process: &crate::process::ProcessDeps, pid: u32) -> String {
    let f = lock_kill_seam(process).ps_comm.clone();
    f(pid).await
}

async fn real_command_for_pid(pid: u32, path: mainframe_runtime::ResolvedPath) -> String {
    mainframe_runtime::process::inspect::command_name(pid, Some(&path))
        .await
        .unwrap_or_else(|| "unknown".to_string())
}

pub(super) enum SignalFailure {
    NoWriter,
    Probe(LsofError),
    Survivors(Vec<u32>),
    SignalFailed(String),
}

pub(super) async fn writer_identities(
    process: &crate::process::ProcessDeps,
    writers: Vec<u32>,
) -> Vec<(u32, Result<ProcessIdentity, InspectionError>)> {
    let mut identities = Vec::with_capacity(writers.len());
    for pid in writers {
        if pid == std::process::id() {
            continue;
        }
        match process.inspect(pid).await {
            Ok(Some(info)) => identities.push((pid, Ok(info.identity))),
            Ok(None) => {}
            Err(error) => identities.push((pid, Err(error))),
        }
    }
    identities
}

pub(super) async fn signal_writers(
    process: &crate::process::ProcessDeps,
    output_path: &str,
    tracked: Option<&ProcessIdentity>,
) -> Result<(), SignalFailure> {
    let writers = lsof_writers(process, output_path)
        .await
        .map_err(SignalFailure::Probe)?;
    if writers.is_empty() {
        return Err(SignalFailure::NoWriter);
    }
    let mut failed = None;
    for (pid, identity) in writer_identities(process, writers).await {
        let identity = match identity {
            Ok(identity) => identity,
            Err(error) => {
                failed = Some(format!("pid {pid}: {error}"));
                continue;
            }
        };
        if tracked.is_some_and(|prior| prior.pid == pid && !prior.matches_observed(&identity)) {
            continue;
        }
        let result = sigterm_then_kill(process, &identity).await;
        if let Some(error) = result.error {
            tracing::warn!(pid, %error, "signal failed for one pid");
            if !result.ok {
                failed = Some(error);
            }
        }
    }
    if let Some(error) = failed {
        return Err(SignalFailure::SignalFailed(error));
    }
    let survivors = lsof_writers(process, output_path)
        .await
        .map_err(SignalFailure::Probe)?;
    if survivors.is_empty() {
        Ok(())
    } else {
        Err(SignalFailure::Survivors(survivors))
    }
}

#[cfg(test)]
#[path = "os_tests.rs"]
mod tests;
