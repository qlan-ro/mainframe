//! Reaps tunnel and launch children orphaned by a previous daemon run. Reads the
//! pidfile registry and, for each recorded pid still alive with its recorded
//! start time (guarding against PID reuse), kills it — the pid for tunnels, the
//! whole process GROUP for detached launch trees. Delivery escalates
//! SIGTERM → (grace) → SIGKILL. Every handled record is pruned; a record is kept
//! only when the orphan is still alive but the kill failed (EPERM). On win32
//! a pid's start time cannot be read, so the sweep skips and leaves the registry.

use std::sync::Arc;
use std::time::Duration;

use mainframe_runtime::process::Signal;
use mainframe_runtime::process::identity::Inspection;
use mainframe_types::BoxFuture;
use mainframe_types::time::now_ms;
use tokio::time::sleep;

use super::child_registry::{ChildRegistryPort, ManagedChildEntry};

const SIGTERM_GRACE: Duration = Duration::from_millis(2_000);

/// Reads a pid's kernel start time (see `mainframe_runtime::process::identity`).
pub type InspectFn = Arc<dyn Fn(u32) -> Inspection + Send + Sync>;

/// Delivers a signal to `pid` (or its process group when `group`). Returns true
/// when the target was signalled or is already gone; false when the kill failed
/// for any other reason (e.g. EPERM), which tells the sweep to keep the record.
pub type KillFn = Arc<dyn Fn(i64, Signal, bool) -> bool + Send + Sync>;

/// Platform whose process inspection the sweep needs; win32 has none.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SweepPlatform {
    Win32,
    Other,
}

fn current_platform() -> SweepPlatform {
    if cfg!(windows) {
        SweepPlatform::Win32
    } else {
        SweepPlatform::Other
    }
}

/// Whether a launch tree still has members although its first process ended.
pub type HasOrphansFn =
    Arc<dyn for<'a> Fn(&'a ManagedChildEntry) -> BoxFuture<'a, bool> + Send + Sync>;

pub struct SweepDeps {
    pub inspect: InspectFn,
    pub has_orphans: HasOrphansFn,
    pub kill: KillFn,
    /// Platform override; None resolves to the host platform.
    pub platform: Option<SweepPlatform>,
    /// Grace before escalating SIGTERM → SIGKILL; None uses `SIGTERM_GRACE` (tests pass 0).
    pub grace: Option<Duration>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SweepResult {
    pub total: usize,
    pub reaped: usize,
    pub skipped: usize,
}

/// Whether the process holding the record's pid is still the child the record
/// names, or `None` when no process holds the pid. A process whose start time
/// cannot be read is not ours to signal.
fn identity_matches(entry: &ManagedChildEntry, deps: &SweepDeps) -> Option<bool> {
    let pid = u32::try_from(entry.pid).ok()?;
    match (deps.inspect)(pid) {
        Ok(None) => None,
        Ok(Some(info)) => Some(info.identity.started == entry.started),
        Err(_) => Some(false),
    }
}

/// Deliver a signal to `pid` or, for launch trees, its whole process group.
///
/// ESRCH (the orphan died between the identity check and the signal) counts
/// as delivered: the process is gone, so the record is pruned now instead of
/// being retained for the next boot's sweep. Any other failure (EPERM) returns
/// `false` and keeps the record.
pub(crate) fn default_kill(pid: i64, kind: Signal, group: bool) -> bool {
    use mainframe_runtime::process::{Target, signal};
    let Ok(pid) = u32::try_from(pid) else {
        return false;
    };
    let target = if group {
        Target::Group(pid)
    } else {
        Target::Pid(pid)
    };
    match signal(target, kind) {
        Ok(_) => true,
        Err(error) => {
            tracing::warn!(pid, %error, "sweep signal failed");
            false
        }
    }
}

/// The id can name another group by now, so a member has to run in the launch's
/// folder. A restart of the computer ended every recorded child.
async fn default_has_orphans(entry: &ManagedChildEntry) -> bool {
    use mainframe_runtime::process::inspect;
    let booted_at = now_ms() - mainframe_runtime::process::uptime_ms();
    let (Ok(group), Some(folder)) = (u32::try_from(entry.pid), &entry.folder) else {
        return false;
    };
    if entry.spawned_at < booted_at || !mainframe_runtime::process::is_group_alive(group) {
        return false;
    }
    let Ok(folder) = tokio::fs::canonicalize(folder).await else {
        return false;
    };
    for member in inspect::group_members(group, None)
        .await
        .unwrap_or_default()
    {
        let runs_in = inspect::cwd(member, None).await;
        if runs_in.is_some_and(|cwd| std::path::Path::new(&cwd).starts_with(&folder)) {
            return true;
        }
    }
    false
}

/// Default process inspection and signal delivery.
pub fn default_sweep_deps() -> SweepDeps {
    SweepDeps {
        inspect: Arc::new(mainframe_runtime::process::identity::inspect),
        has_orphans: Arc::new(|entry| Box::pin(default_has_orphans(entry))),
        kill: Arc::new(default_kill),
        platform: None,
        grace: None,
    }
}

pub async fn sweep_stray_children(
    registry: &dyn ChildRegistryPort,
    deps: &SweepDeps,
) -> SweepResult {
    let entries = registry.list().await;
    let total = entries.len();
    let mut reaped = 0usize;

    let platform = deps.platform.unwrap_or_else(current_platform);
    if platform == SweepPlatform::Win32 {
        if total > 0 {
            tracing::warn!(
                total,
                "startup child sweep unsupported on win32; leaving registry intact so orphaned pids are not lost",
            );
        }
        return SweepResult {
            total,
            reaped: 0,
            skipped: total,
        };
    }

    for entry in entries {
        match reap_entry(deps, &entry).await {
            Reap::Reaped => {
                reaped += 1;
                registry.remove(entry.pid).await;
            }
            Reap::Prune => registry.remove(entry.pid).await,
            Reap::Keep => {}
        }
    }

    SweepResult {
        total,
        reaped,
        skipped: total - reaped,
    }
}

#[cfg(test)]
#[path = "sweep_tests.rs"]
mod tests;

/// What the sweep does with one record.
enum Reap {
    /// The orphan was signalled; drop its record.
    Reaped,
    /// The pid is gone or belongs to another process; drop the record.
    Prune,
    /// The orphan may still be alive (the kill failed); keep the record.
    Keep,
}

async fn reap_entry(deps: &SweepDeps, entry: &ManagedChildEntry) -> Reap {
    let identity = identity_matches(entry, deps);
    let leaderless = identity.is_none() && entry.group && (deps.has_orphans)(entry).await;
    if identity != Some(true) && !leaderless {
        tracing::debug!(
            pid = entry.pid,
            kind = ?entry.kind,
            label = %entry.label,
            alive = identity.is_some(),
            "pruning child registry entry (process gone or not ours)",
        );
        return Reap::Prune;
    }

    tracing::warn!(
        pid = entry.pid,
        kind = ?entry.kind,
        label = %entry.label,
        group = entry.group,
        "reaping stray child orphaned by a previous daemon run",
    );
    if !(deps.kill)(entry.pid, Signal::Term, entry.group) {
        tracing::warn!(
            pid = entry.pid,
            kind = ?entry.kind,
            label = %entry.label,
            "kept child registry entry: kill failed, orphan may still be alive",
        );
        return Reap::Keep;
    }

    // `kill` reports signal delivery, not death. Mirror stop()'s TERM→KILL
    // ladder: after a grace period, SIGKILL an orphan that ignored or
    // slow-handled SIGTERM. A group outlives a leader that died on SIGTERM,
    // and its id cannot be reused while any member lives, so it is killed
    // unless the leader's pid now names another process.
    sleep(deps.grace.unwrap_or(SIGTERM_GRACE)).await;
    match identity_matches(entry, deps) {
        Some(true) => {
            tracing::warn!(
                pid = entry.pid,
                kind = ?entry.kind,
                label = %entry.label,
                "orphan survived SIGTERM, sending SIGKILL",
            );
            (deps.kill)(entry.pid, Signal::Kill, entry.group);
        }
        None if entry.group => {
            tracing::debug!(pid = entry.pid, label = %entry.label, "leader gone; SIGKILL to the group");
            (deps.kill)(entry.pid, Signal::Kill, true);
        }
        _ => {}
    }
    Reap::Reaped
}
