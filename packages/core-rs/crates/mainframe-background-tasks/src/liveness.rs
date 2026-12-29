//! Periodic check that running shell tasks still have a process writing their
//! spool file, so a task whose shell died without a CLI notification stops,
//! and of the port a server among them listens on.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::broadcast::error::RecvError;
use tokio::task::JoinHandle;

use mainframe_types::background_task::{BackgroundTask, BackgroundTaskStatus};

use crate::process::Writers;
use crate::servers::{runs_tests_or_builds, served_port};
use crate::tracker::{BackgroundTaskTracker, TerminalUpdate};

const TICK: Duration = Duration::from_secs(5);
/// A task younger than this is never probed: its shell may not have opened
/// the spool file yet.
const GRACE_MS: i64 = 10_000;
/// A wall-clock gap longer than this many tick periods means the machine
/// slept, so one empty probe is enough to stop a task.
const WAKE_DELTA_MULT: i64 = 2;

/// From this age on, a task is probed every `BACKOFF_MS`, not every tick.
const BACKOFF_AGE_MS: i64 = 60_000;
const BACKOFF_MS: i64 = 30_000;

/// What one probe history is about. A task that starts again or moves to
/// another file begins a new one.
#[derive(Clone, PartialEq, Eq, Hash)]
struct Run {
    chat_id: String,
    task_id: String,
    started_at: i64,
    file: String,
}

struct Probe {
    at: i64,
    missing: bool,
}

type Probes = HashMap<Run, Probe>;

/// Aborts the sweep loop when stopped or dropped.
pub struct LivenessSchedulerHandle {
    handle: JoinHandle<()>,
}

impl LivenessSchedulerHandle {
    pub fn stop(&self) {
        self.handle.abort();
    }
}

impl Drop for LivenessSchedulerHandle {
    fn drop(&mut self) {
        self.handle.abort();
    }
}

/// Whether the wall clock moved further than the tick period can explain.
fn is_wake(delta_ms: i64, period: Duration) -> bool {
    let period_ms = i64::try_from(period.as_millis()).unwrap_or(i64::MAX);
    delta_ms > period_ms.saturating_mul(WAKE_DELTA_MULT)
}

fn is_due(run: &Run, last: Option<&Probe>, now: i64, woke: bool) -> bool {
    let age = now - run.started_at;
    age >= GRACE_MS
        && (woke || age < BACKOFF_AGE_MS || last.is_none_or(|probe| now - probe.at >= BACKOFF_MS))
}

async fn run_liveness_sweep(
    tracker: &BackgroundTaskTracker,
    probes: &mut Probes,
    now: i64,
    woke: bool,
) {
    let running: HashSet<Run> = tracker
        .running_bash()
        .into_iter()
        .filter_map(|(chat_id, task)| {
            Some(Run {
                chat_id,
                task_id: task.id,
                started_at: task.started_at,
                file: task.output_path?,
            })
        })
        .collect();
    probes.retain(|run, _| running.contains(run));
    let due: Vec<_> = running
        .into_iter()
        .filter(|run| is_due(run, probes.get(run), now, woke))
        .collect();
    if due.is_empty() {
        return;
    }
    let files = due.iter().map(|run| run.file.clone()).collect();
    let writers = tracker
        .processes()
        .writers(files)
        .await
        .inspect_err(|error| tracing::debug!(%error, "liveness probe failed"))
        .unwrap_or_default();
    note_servers(tracker, &due, &writers).await;
    for run in due {
        let probe = probes.entry(run.clone()).or_insert(Probe {
            at: now,
            missing: false,
        });
        probe.at = now;
        // No answer for a file proves nothing; never stop a task on it.
        let Some(pids) = writers.get(&run.file) else {
            continue;
        };
        let was_missing = std::mem::replace(&mut probe.missing, pids.is_empty());
        if pids.is_empty() && (woke || was_missing) {
            stop_if_current(tracker, run);
        }
    }
}

/// Record the port of each task that serves one. No answer leaves the last
/// one standing.
async fn note_servers(tracker: &BackgroundTaskTracker, due: &[Run], writers: &Writers) {
    if writers.values().all(Vec::is_empty) {
        return;
    }
    let processes = tracker.processes();
    let listeners = match processes.listeners().await {
        Ok(listeners) => listeners,
        Err(error) => {
            tracing::debug!(%error, "listener probe failed");
            return;
        }
    };
    for run in due {
        let Some(pids) = writers.get(&run.file).filter(|pids| !pids.is_empty()) else {
            continue;
        };
        let task = current(tracker, run).filter(|task| !runs_tests_or_builds(&task.command));
        if task.is_some() {
            let port = served_port(processes, &listeners, pids);
            tracker.set_port(&run.chat_id, &run.task_id, port);
        }
    }
}

/// The task of a probed run, unless it ended, restarted or moved to another
/// file while the probe ran.
fn current(tracker: &BackgroundTaskTracker, run: &Run) -> Option<BackgroundTask> {
    tracker.get(&run.chat_id, &run.task_id).filter(|task| {
        task.started_at == run.started_at
            && task.status == BackgroundTaskStatus::Running
            && task.output_path.as_deref() == Some(run.file.as_str())
    })
}

fn stop_if_current(tracker: &BackgroundTaskTracker, run: Run) {
    if current(tracker, &run).is_some() {
        tracker.end(
            &run.chat_id,
            &run.task_id,
            TerminalUpdate {
                status: BackgroundTaskStatus::Stopped,
                output_path: run.file,
                summary: "process gone (liveness sweep)".to_string(),
                usage: None,
            },
        );
    }
}

/// Sweep periodically until the returned handle is stopped or dropped.
pub fn start_liveness_scheduler(tracker: Arc<BackgroundTaskTracker>) -> LivenessSchedulerHandle {
    start_liveness_scheduler_with_clock(tracker, TICK, mainframe_types::time::now_ms)
}

fn start_liveness_scheduler_with_clock(
    tracker: Arc<BackgroundTaskTracker>,
    period: Duration,
    clock: impl Fn() -> i64 + Send + 'static,
) -> LivenessSchedulerHandle {
    let mut events = tracker.subscribe();
    let handle = tokio::spawn(async move {
        let mut probes = Probes::new();
        loop {
            while !tracker.has_running_bash() {
                if let Err(RecvError::Closed) = events.recv().await {
                    return;
                }
            }
            let before = clock();
            tokio::time::sleep(period).await;
            let now = clock();
            let slept_ms = now - before;
            let woke = is_wake(slept_ms, period);
            if woke {
                tracing::info!(slept_ms, "wake detected (wall-clock jump)");
            }
            run_liveness_sweep(&tracker, &mut probes, now, woke).await;
        }
    });
    LivenessSchedulerHandle { handle }
}

#[cfg(test)]
#[path = "liveness_tests.rs"]
mod tests;
