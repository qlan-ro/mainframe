//! Stopping verified processes: SIGTERM, a grace period, then SIGKILL for
//! whatever is left.

use std::time::Duration;

use mainframe_runtime::process::Signal;

use crate::process::{LsofError, ProcessIdentity, ProcessOps, file_writers};

const SIGKILL_GRACE: Duration = Duration::from_millis(800);

/// The processes writing a file, each pinned to its start time.
#[derive(Default)]
pub(super) struct PinnedWriters {
    pub(super) verified: Vec<ProcessIdentity>,
    /// One message per writer whose identity could not be read.
    pub(super) unverified: Vec<String>,
}

/// Pin `writers`, the answer of an earlier probe of `file`. A second probe
/// drops any pid that stopped writing in between: it may name another
/// process by now. The daemon itself is never a writer to stop.
pub(super) async fn pin_writers(
    processes: &dyn ProcessOps,
    file: &str,
    writers: Vec<u32>,
) -> Result<PinnedWriters, LsofError> {
    let mut pinned = PinnedWriters::default();
    for pid in writers {
        if pid == std::process::id() {
            continue;
        }
        match processes.inspect(pid) {
            Ok(Some(process)) => pinned.verified.push(process.identity),
            Ok(None) => {}
            Err(error) => pinned.unverified.push(format!("pid {pid}: {error}")),
        }
    }
    if !pinned.verified.is_empty() {
        let still_writing = file_writers(processes, file).await?;
        pinned
            .verified
            .retain(|writer| still_writing.contains(&writer.pid));
    }
    Ok(pinned)
}

/// Why the root of a process tree may still be running.
#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub(super) struct TerminateError(pub(super) String);

/// Stop `root` and everything it spawned. `Ok(Some(_))` names the
/// descendants that could not be handled; `Err` means `root` itself may
/// still be running.
pub(super) async fn terminate(
    processes: &dyn ProcessOps,
    root: ProcessIdentity,
) -> Result<Option<String>, TerminateError> {
    let term = signal_tree(processes, vec![root], Signal::Term).await;
    if !term.follow_up.is_empty() {
        tokio::time::sleep(SIGKILL_GRACE).await;
    }
    // Start from every process that got SIGTERM: a child that outlived its
    // parent can no longer be found through the root.
    let kill = signal_tree(processes, term.follow_up, Signal::Kill).await;

    let root_failed = kill.refused.contains(&root.pid);
    let mut details = Vec::new();
    for (signal, failures) in [("SIGTERM", term.failures), ("SIGKILL", kill.failures)] {
        if !failures.is_empty() {
            details.push(format!("{signal}: {}", failures.join("; ")));
        }
    }
    let details = (!details.is_empty()).then(|| details.join("; "));
    match details {
        Some(details) if root_failed => Err(TerminateError(details)),
        details => Ok(details),
    }
}

#[derive(Default)]
struct Delivery {
    /// Signalled, or not signalled because of an error.
    follow_up: Vec<ProcessIdentity>,
    refused: Vec<u32>,
    failures: Vec<String>,
}

/// Signal each of `roots` and their descendants, parents first. A failure
/// for one process does not keep the rest from being signalled.
async fn signal_tree(
    processes: &dyn ProcessOps,
    roots: Vec<ProcessIdentity>,
    signal: Signal,
) -> Delivery {
    let mut delivery = Delivery::default();
    let mut tree = roots;
    let mut index = 0;
    while let Some(&parent) = tree.get(index) {
        for child in children_of(processes, parent, &mut delivery.failures).await {
            if !tree.contains(&child) {
                tree.push(child);
            }
        }
        index += 1;
    }
    for identity in tree {
        match processes.signal(identity, signal) {
            Ok(true) => delivery.follow_up.push(identity),
            Ok(false) => {}
            Err(error) => {
                tracing::warn!(pid = identity.pid, ?signal, %error, "process signal failed");
                delivery.follow_up.push(identity);
                delivery.refused.push(identity.pid);
                let failure = format!("pid {}: {error}", identity.pid);
                delivery.failures.push(failure);
            }
        }
    }
    delivery
}

async fn children_of(
    processes: &dyn ProcessOps,
    parent: ProcessIdentity,
    failures: &mut Vec<String>,
) -> Vec<ProcessIdentity> {
    if !processes.is_running(parent).unwrap_or(false) {
        return Vec::new();
    }
    let pids = match processes.children(parent.pid).await {
        Ok(pids) => pids,
        Err(error) => {
            failures.push(format!("pid {}: pgrep: {error}", parent.pid));
            return Vec::new();
        }
    };
    let mut children = Vec::new();
    for pid in pids {
        match processes.inspect(pid) {
            Ok(Some(child)) if child.parent == parent.pid => children.push(child.identity),
            Ok(_) => {}
            Err(error) => failures.push(format!("pid {pid}: {error}")),
        }
    }
    // `parent.pid` may have passed to another process during the lookup.
    if processes.is_running(parent).unwrap_or(false) {
        children
    } else {
        Vec::new()
    }
}

#[cfg(test)]
#[path = "terminate_tests.rs"]
mod tests;
