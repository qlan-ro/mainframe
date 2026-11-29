//! Periodic check that running bash tasks still have a process writing their
//! spool file, so a task whose shell died without a CLI notification stops.

use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use tokio::task::JoinHandle;

use mainframe_types::background_task::BackgroundTaskStatus;

use crate::lsof::lsof_writers;
use crate::tracker::{BackgroundTaskTracker, TerminalUpdate};

const TICK: Duration = Duration::from_secs(5);
/// A task younger than this is never probed: its shell may not have opened
/// the spool file yet.
const GRACE_MS: i64 = 10_000;
/// A wall-clock gap longer than this many tick periods means the machine
/// slept, so one empty probe is enough to stop a task.
const WAKE_DELTA_MULT: i64 = 2;

const PROBES_PER_SWEEP: usize = 2;
const BACKOFF_AGE_MS: i64 = 60_000;
const BACKOFF_MS: i64 = 30_000;

type Probes = HashMap<(String, String, i64), Probe>;

struct Probe {
    at: i64,
    missing: bool,
}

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

async fn run_liveness_sweep(
    tracker: &BackgroundTaskTracker,
    probes: &mut Probes,
    now: i64,
    force_wake: bool,
) {
    let running: HashMap<_, _> = tracker
        .running_bash()
        .into_iter()
        .map(|(chat, task)| ((chat, task.id.clone(), task.started_at), task))
        .collect();
    probes.retain(|key, _| running.contains_key(key));
    let mut due: Vec<_> = running
        .into_iter()
        .filter(|(key, task)| {
            let age = now - task.started_at;
            age >= GRACE_MS
                && (force_wake
                    || age < BACKOFF_AGE_MS
                    || probes
                        .get(key)
                        .is_none_or(|probe| now - probe.at >= BACKOFF_MS))
        })
        .collect();
    due.sort_unstable_by_key(|(key, _)| probes.get(key).map(|probe| probe.at));
    let eligible = due.into_iter().filter_map(|(key, task)| {
        let path = task.output_path?;
        Some((key, path))
    });
    for (key, output_path) in eligible.take(PROBES_PER_SWEEP) {
        let probe = probes.entry(key.clone()).or_insert(Probe {
            at: now,
            missing: false,
        });
        probe.at = now;
        probe_task(tracker, &key, output_path, probe, force_wake).await;
    }
}

async fn probe_task(
    tracker: &BackgroundTaskTracker,
    (chat_id, task_id, started_at): &(String, String, i64),
    output_path: String,
    probe: &mut Probe,
    force_wake: bool,
) {
    // A failed probe proves nothing; never stop a task on it.
    let Ok(pids) = lsof_writers(&tracker.process, &output_path).await else {
        return;
    };
    if !tracker.get(chat_id, task_id).is_some_and(|task| {
        task.started_at == *started_at
            && task.status == BackgroundTaskStatus::Running
            && task.output_path.as_deref() == Some(output_path.as_str())
    }) {
        return;
    }
    if let Some(&pid) = pids.first() {
        tracker.track_writer(chat_id, task_id, pid).await;
        probe.missing = false;
    } else if force_wake || probe.missing {
        tracker.end(
            chat_id,
            task_id,
            TerminalUpdate {
                status: BackgroundTaskStatus::Stopped,
                output_path,
                summary: "process gone (liveness sweep)".to_string(),
                usage: None,
            },
        );
    } else {
        probe.missing = true;
    }
}

/// Sweep periodically until the returned handle is stopped or dropped.
pub fn start_liveness_scheduler(tracker: Arc<BackgroundTaskTracker>) -> LivenessSchedulerHandle {
    start_liveness_scheduler_every(tracker, TICK)
}

fn start_liveness_scheduler_every(
    tracker: Arc<BackgroundTaskTracker>,
    period: Duration,
) -> LivenessSchedulerHandle {
    start_liveness_scheduler_with_clock(tracker, period, mainframe_types::time::now_ms)
}

fn start_liveness_scheduler_with_clock(
    tracker: Arc<BackgroundTaskTracker>,
    period: Duration,
    clock: impl Fn() -> i64 + Send + 'static,
) -> LivenessSchedulerHandle {
    let mut events = tracker.subscribe();
    let handle = tokio::spawn(async move {
        let mut probes = Probes::new();
        let mut last_tick = clock();
        loop {
            if !tracker.has_running_bash() {
                probes.clear();
                while !tracker.has_running_bash() {
                    if let Err(tokio::sync::broadcast::error::RecvError::Closed) =
                        events.recv().await
                    {
                        return;
                    }
                }
                last_tick = clock();
            }
            tokio::time::sleep(period).await;
            if !tracker.has_running_bash() {
                continue;
            }
            let now = clock();
            let delta = now - last_tick;
            last_tick = now;
            let force_wake = is_wake(delta, period);
            if force_wake {
                tracing::info!(delta, "wake detected (wall-clock jump)");
            }
            run_liveness_sweep(&tracker, &mut probes, now, force_wake).await;
        }
    });
    LivenessSchedulerHandle { handle }
}

#[cfg(test)]
#[path = "liveness_tests.rs"]
mod tests;
