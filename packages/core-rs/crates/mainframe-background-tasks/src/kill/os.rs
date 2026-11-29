use super::{GRACE_MS, StopResult};
pub(super) use tree::signal_each;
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
    use mainframe_runtime::process::{Target, signal};
    let path = lock_kill_seam(process).path.clone();
    let kind = match kind {
        Signal::Sigterm => mainframe_runtime::process::Signal::Term,
        Signal::Sigkill => mainframe_runtime::process::Signal::Kill,
    };
    let tree = verified_tree(process, root, &path).await;
    signal_verified(process, &tree, |pid| {
        signal(Target::Pid(pid), kind).map(|_| ())
    })
    .await
}

pub(super) async fn signal_verified(
    process: &crate::process::ProcessDeps,
    tree: &[ProcessIdentity],
    mut send: impl FnMut(u32) -> std::io::Result<()>,
) -> Result<(), TreeKillError> {
    let mut outcomes = Vec::with_capacity(tree.len());
    for (index, identity) in tree.iter().enumerate() {
        let outcome = match process.matches(identity).await {
            Ok(true) => send(identity.pid),
            Ok(false) if index == 0 => return Ok(()),
            Ok(false) => Ok(()),
            Err(error) if index == 0 => {
                return Err(TreeKillError {
                    root_failed: true,
                    detail: format!("pid {}: {error}", identity.pid),
                });
            }
            Err(error) => Err(std::io::Error::other(error)),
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
) -> Vec<ProcessIdentity> {
    use mainframe_runtime::process::inspect;
    let mut tree = vec![root.clone()];
    let mut index = 0;
    while let Some(parent) = tree.get(index).cloned() {
        if matches!(process.matches(&parent).await, Ok(true)) {
            let mut children = Vec::new();
            for pid in inspect::children(parent.pid, Some(path)).await {
                if let Ok(Some(child)) = process.inspect(pid).await
                    && child.parent == parent.pid
                    && !tree.iter().any(|entry| entry.pid == pid)
                {
                    children.push(child.identity);
                }
            }
            if matches!(process.matches(&parent).await, Ok(true)) {
                tree.extend(children);
            }
        }
        index += 1;
    }
    tree
}

pub(super) async fn sigterm_then_kill(
    process: &crate::process::ProcessDeps,
    identity: &ProcessIdentity,
) -> StopResult {
    let pid = identity.pid;
    if let Some(result) = stop_if_unmatched(process, identity).await {
        return result;
    }
    if let Err(sig_err) = tree_kill(process, identity, Signal::Sigterm).await {
        tracing::warn!(pid, error = %sig_err, "SIGTERM failed");
    }
    tokio::time::sleep(Duration::from_millis(GRACE_MS)).await;
    if let Some(result) = stop_if_unmatched(process, identity).await {
        return result;
    }
    // `ok` reports the root; descendants the SIGKILL missed ride along in
    // `error` so the caller can log them without disowning a killed root.
    match tree_kill(process, identity, Signal::Sigkill).await {
        Ok(()) => StopResult {
            ok: true,
            error: None,
        },
        Err(kill_err) => StopResult {
            ok: !kill_err.root_failed,
            error: Some(kill_err.detail),
        },
    }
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

/// The reason a `killOneTaskOS` attempt did not signal a live writer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum OsKillReason {
    NoOutputPath,
    NoWriter,
    Survivors,
    SignalFailed,
}

pub(super) enum OsKillOutcome {
    Ok,
    Err { reason: OsKillReason, error: String },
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

pub(super) async fn kill_one_task_os(
    process: &crate::process::ProcessDeps,
    output_path: Option<&str>,
    tracked: Option<&ProcessIdentity>,
) -> OsKillOutcome {
    let Some(output_path) = output_path else {
        return OsKillOutcome::Err {
            reason: OsKillReason::NoOutputPath,
            error: "no outputPath".to_string(),
        };
    };
    let writers = lsof_writers(process, output_path).await;
    if writers.is_empty() {
        return OsKillOutcome::Err {
            reason: OsKillReason::NoWriter,
            error: "no live writer".to_string(),
        };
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
        if tracked.is_some_and(|prior| prior.pid == pid && *prior != identity) {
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
        return OsKillOutcome::Err {
            reason: OsKillReason::SignalFailed,
            error,
        };
    }
    survivors_outcome(lsof_writers(process, output_path).await)
}

fn survivors_outcome(remaining: Vec<u32>) -> OsKillOutcome {
    if !remaining.is_empty() {
        let joined = remaining
            .iter()
            .map(|p| p.to_string())
            .collect::<Vec<_>>()
            .join(",");
        return OsKillOutcome::Err {
            reason: OsKillReason::Survivors,
            error: format!("pids still alive: {joined}"),
        };
    }
    OsKillOutcome::Ok
}
