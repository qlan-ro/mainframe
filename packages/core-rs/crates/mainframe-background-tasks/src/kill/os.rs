use super::{GRACE_MS, StopResult};
use crate::identity::ProcessIdentity;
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
    let Some(info) = process
        .inspect(root.pid)
        .await
        .filter(|p| p.identity == *root)
    else {
        return Ok(());
    };
    if info.group == root.pid {
        return signal_each(&[root.pid], |pid| {
            signal(Target::Group(pid), kind).map(|_| ())
        });
    }

    let tree = verified_tree(process, root, &path).await;
    if !process.matches(root).await {
        return Ok(());
    }
    let mut outcomes = Vec::with_capacity(tree.len());
    for identity in &tree {
        let outcome = if process.matches(identity).await {
            signal(Target::Pid(identity.pid), kind).map(|_| ())
        } else {
            Ok(())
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
        if process.matches(&parent).await {
            let mut children = Vec::new();
            for pid in inspect::children(parent.pid, Some(path)).await {
                if let Some(child) = process.inspect(pid).await
                    && child.parent == parent.pid
                    && !tree.iter().any(|entry| entry.pid == pid)
                {
                    children.push(child.identity);
                }
            }
            if process.matches(&parent).await {
                tree.extend(children);
            }
        }
        index += 1;
    }
    tree
}

/// Signal every pid in `pids` (parent first), continuing past failures so one
/// EPERM never leaves the rest of the tree unsignalled; a pid already gone
/// (ESRCH) is not a failure. Only after every pid was tried does it report
/// the ones that failed, and whether the root (`pids[0]`) was among them, so
/// a caller can tell a surviving root from an unsignalled descendant.
pub(super) fn signal_each(
    pids: &[u32],
    mut send: impl FnMut(u32) -> std::io::Result<()>,
) -> Result<(), TreeKillError> {
    let mut root_failed = false;
    let failures: Vec<String> = pids
        .iter()
        .enumerate()
        .filter_map(|(index, &pid)| match send(pid) {
            Ok(()) => None,
            Err(error) => {
                tracing::warn!(pid, %error, "tree kill signal failed");
                root_failed |= index == 0;
                Some(format!("pid {pid}: {error}"))
            }
        })
        .collect();
    if failures.is_empty() {
        Ok(())
    } else {
        Err(TreeKillError {
            root_failed,
            detail: failures.join("; "),
        })
    }
}

pub(super) async fn sigterm_then_kill(
    process: &crate::process::ProcessDeps,
    identity: &ProcessIdentity,
) -> StopResult {
    let pid = identity.pid;
    let exited = StopResult {
        ok: true,
        error: None,
    };
    if !process.matches(identity).await {
        return exited;
    }
    if let Err(sig_err) = tree_kill(process, identity, Signal::Sigterm).await {
        tracing::warn!(pid, error = %sig_err, "SIGTERM failed; trying SIGKILL");
    }
    tokio::time::sleep(Duration::from_millis(GRACE_MS)).await;
    if !process.matches(identity).await {
        return exited;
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
}

pub(super) enum OsKillOutcome {
    Ok,
    Err { reason: OsKillReason, error: String },
}

pub(super) async fn writer_identities(
    process: &crate::process::ProcessDeps,
    writers: Vec<u32>,
) -> Vec<ProcessIdentity> {
    let mut identities = Vec::with_capacity(writers.len());
    for pid in writers {
        if pid != std::process::id()
            && let Some(info) = process.inspect(pid).await
        {
            identities.push(info.identity);
        }
    }
    identities
}

/// OS-level kill for a single task: identify writers via lsof, signal them, then
/// re-check there are no survivors.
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
    for identity in writer_identities(process, writers).await {
        let pid = identity.pid;
        if tracked.is_some_and(|prior| prior.pid == pid && *prior != identity) {
            continue;
        }
        let r = sigterm_then_kill(process, &identity).await;
        if !r.ok {
            tracing::warn!(pid, error = ?r.error, "signal failed for one pid");
        }
    }
    let remaining = lsof_writers(process, output_path).await;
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
