//! Stopping background tasks: the CLI session's own stop request first, then
//! signals to the processes writing the task's spool file.

use mainframe_types::BoxFuture;
use mainframe_types::background_task::{BackgroundTask, BackgroundTaskStatus};

use crate::process::{LsofError, ProcessOps, file_writers};
use crate::tracker::{BackgroundTaskTracker, TerminalUpdate};

mod chat;
mod sweep;
mod terminate;

pub use chat::{KillTasksForChatArgs, kill_tasks_for_chat};
use terminate::{pin_writers, terminate};

/// How a task was stopped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Via {
    /// The CLI session stopped it.
    StopTask,
    /// Its spool writers were signalled.
    Signal,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KillOutcome {
    pub via: Via,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum KillError {
    #[error("task not found")]
    NotFound,
    #[error("recovered background tasks cannot be stopped")]
    Recovered,
    #[error("{0}")]
    SignalFailed(String),
    #[error("writer probe failed: {0}")]
    ProbeFailed(#[from] LsofError),
    /// No session stopped the task and there was nothing to signal: no
    /// process writes its spool file, or it has no spool file at all.
    /// Carries the session's error when one refused.
    #[error("{}", stop_error.as_ref().map_or("no live writer", |refused| &refused.0))]
    Unreachable { stop_error: Option<StopRefused> },
    /// Writers were signalled but these pids still hold the spool file.
    #[error("pids still alive: {}", join_pids(pids))]
    Survivors { pids: Vec<u32> },
}

fn join_pids(pids: &[u32]) -> String {
    pids.iter()
        .map(u32::to_string)
        .collect::<Vec<_>>()
        .join(",")
}

/// The part of a live CLI session the kill path needs.
pub trait SessionLike: Send + Sync {
    fn stop_background_task<'a>(
        &'a self,
        task_id: &'a str,
    ) -> BoxFuture<'a, Result<(), StopRefused>>;
}

/// The session's reason for not stopping a task.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{0}")]
pub struct StopRefused(pub String);

pub struct KillArgs<'a> {
    pub chat_id: &'a str,
    pub task_id: &'a str,
    /// `None` when the chat has no live CLI, for example a task recovered
    /// after a daemon restart.
    pub session: Option<&'a dyn SessionLike>,
    pub tracker: &'a BackgroundTaskTracker,
}

/// Stop one task. A task the CLI agreed to stop ends through the CLI's own
/// notification; a signalled task is marked stopped here.
pub async fn kill_background_task(args: KillArgs<'_>) -> Result<KillOutcome, KillError> {
    let task = args
        .tracker
        .get(args.chat_id, args.task_id)
        .ok_or(KillError::NotFound)?;
    stop_task(args.tracker, args.chat_id, &task, args.session).await
}

/// Ask the session to stop `task`, falling back to signalling its spool
/// writers. On the signal path the task is marked stopped.
async fn stop_task(
    tracker: &BackgroundTaskTracker,
    chat_id: &str,
    task: &BackgroundTask,
    session: Option<&dyn SessionLike>,
) -> Result<KillOutcome, KillError> {
    if task.recovered == Some(true) {
        return Err(KillError::Recovered);
    }
    let mut stop_error = None;
    if let Some(session) = session {
        let Err(error) = session.stop_background_task(&task.id).await else {
            return Ok(KillOutcome {
                via: Via::StopTask,
                warning: None,
            });
        };
        tracing::warn!(chat_id, task_id = %task.id, %error, "stop_task failed; signalling spool writers");
        stop_error = Some(error);
    }
    let processes = tracker.processes();
    let Some(output_path) = task.output_path.as_deref() else {
        return Err(KillError::Unreachable { stop_error });
    };
    let writers = file_writers(processes, output_path).await?;
    if writers.is_empty() {
        return Err(KillError::Unreachable { stop_error });
    }
    let warning = signal_writers(processes, output_path, writers).await?;
    let pids = file_writers(processes, output_path).await?;
    if !pids.is_empty() {
        return Err(KillError::Survivors { pids });
    }
    mark_stopped(tracker, chat_id, &task.id, "killed via signal");
    Ok(KillOutcome {
        via: Via::Signal,
        warning,
    })
}

/// Stop every process in `writers`. `Ok(Some(_))` names the descendants that
/// could not be handled.
async fn signal_writers(
    processes: &dyn ProcessOps,
    output_path: &str,
    writers: Vec<u32>,
) -> Result<Option<String>, KillError> {
    let pinned = pin_writers(processes, output_path, writers).await?;
    let mut failures = pinned.unverified;
    let mut warnings = Vec::new();
    for writer in pinned.verified {
        match terminate(processes, writer).await {
            Ok(warning) => warnings.extend(warning),
            Err(error) => failures.push(error.0),
        }
    }
    if !failures.is_empty() {
        return Err(KillError::SignalFailed(failures.join("; ")));
    }
    Ok((!warnings.is_empty()).then(|| warnings.join("; ")))
}

fn mark_stopped(tracker: &BackgroundTaskTracker, chat_id: &str, task_id: &str, summary: &str) {
    tracker.end(
        chat_id,
        task_id,
        TerminalUpdate {
            status: BackgroundTaskStatus::Stopped,
            output_path: String::new(),
            summary: summary.to_string(),
            usage: None,
        },
    );
}

#[cfg(test)]
#[path = "kill_tests.rs"]
mod tests;
