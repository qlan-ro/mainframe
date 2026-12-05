//! Stopping every task of a chat, plus a sweep of stray writers in a
//! worktree's spool directory before the worktree is removed.

use std::path::Path;

use mainframe_types::background_task::BackgroundTask;

use super::sweep_output::SweepOutput;
use super::{KillError, SessionLike, Via, mark_stopped, os, stop_task};
use crate::encoding::encode_cwd_segment;
use crate::lsof::lsof_writers;
use crate::spool_root::spool_root;
use crate::spool_walker::walk_spool_tasks;
use crate::tracker::BackgroundTaskTracker;

pub struct KillTasksForChatArgs<'a> {
    pub chat_id: &'a str,
    /// When set, also signal every writer of a spool file under this
    /// worktree's encoded directory, tracked or not.
    pub worktree_path: Option<&'a str>,
    pub session: Option<&'a dyn SessionLike>,
    pub tracker: &'a BackgroundTaskTracker,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KilledEntry {
    pub task_id: String,
    pub via: Via,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FailedEntry {
    pub task_id: String,
    pub error: KillError,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SweptEntry {
    pub pid: u32,
    pub command: String,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct KillTasksForChatResult {
    pub killed: Vec<KilledEntry>,
    pub failed: Vec<FailedEntry>,
    pub swept: Vec<SweptEntry>,
}

/// Stop every running task of the chat and mark each stopped, then sweep the
/// worktree's spool directory if one is given.
pub async fn kill_tasks_for_chat(args: KillTasksForChatArgs<'_>) -> KillTasksForChatResult {
    kill_tasks_for_chat_under(args, &spool_root()).await
}

pub(super) async fn kill_tasks_for_chat_under(
    args: KillTasksForChatArgs<'_>,
    spool_root: &Path,
) -> KillTasksForChatResult {
    let mut result = KillTasksForChatResult::default();
    for task in args.tracker.list_live(args.chat_id) {
        if task.recovered != Some(true) {
            kill_task(&args, &task, &mut result).await;
        }
    }
    if let Some(worktree_path) = args.worktree_path {
        sweep_worktree(&args, worktree_path, spool_root, &mut result).await;
    }

    if !result.failed.is_empty() {
        tracing::warn!(chat_id = %args.chat_id, failed = ?result.failed, "some background tasks could not be stopped");
    }
    if !result.swept.is_empty() {
        tracing::info!(chat_id = %args.chat_id, swept = ?result.swept, "worktree sweep killed extras");
    }
    result
}

async fn kill_task(
    args: &KillTasksForChatArgs<'_>,
    task: &BackgroundTask,
    result: &mut KillTasksForChatResult,
) {
    match stop_task(args.tracker, args.chat_id, task, args.session).await {
        Ok(super::KillOutcome { via, warning }) => {
            // The chat is going away, so don't wait for the CLI's notification.
            if via == Via::StopTask {
                mark_stopped(args.tracker, args.chat_id, &task.id, "killed via stop_task");
            }
            result.killed.push(KilledEntry {
                task_id: task.id.clone(),
                via,
                warning,
            });
        }
        Err(error) => result.failed.push(FailedEntry {
            task_id: task.id.clone(),
            error,
        }),
    }
}

async fn sweep_worktree(
    args: &KillTasksForChatArgs<'_>,
    worktree_path: &str,
    spool_root: &Path,
    result: &mut KillTasksForChatResult,
) {
    let real_worktree = match tokio::fs::canonicalize(worktree_path).await {
        Ok(path) => path,
        Err(error) => {
            tracing::warn!(%error, worktree_path, "worktree sweep aborted");
            return;
        }
    };
    let cwd_seg = encode_cwd_segment(&real_worktree.to_string_lossy());
    for entry in walk_spool_tasks(spool_root, Some(&cwd_seg)).await {
        if args.tracker.is_recovered_output(&entry.fp) {
            continue;
        }
        let Some(output) = SweepOutput::open(spool_root, &entry) else {
            continue;
        };
        match lsof_writers(&args.tracker.process, &output.probe_path).await {
            Ok(writers) => sweep_writers(args.tracker, &entry.fp, writers, result).await,
            Err(error) => result.failed.push(FailedEntry {
                task_id: entry.task_id,
                error: KillError::ProbeFailed(error.to_string()),
            }),
        }
    }
}

async fn sweep_writers(
    tracker: &BackgroundTaskTracker,
    file: &str,
    writers: Vec<u32>,
    result: &mut KillTasksForChatResult,
) {
    for (pid, identity) in os::writer_identities(&tracker.process, writers, None).await {
        let identity = match identity {
            Ok(identity) => identity,
            Err(error) => {
                tracing::warn!(pid, file, %error, "worktree sweep skipped unverified writer");
                continue;
            }
        };
        let command = os::command_for_pid(&tracker.process, pid).await;
        let outcome = os::sigterm_then_kill(&tracker.process, &identity).await;
        if outcome.ok {
            tracing::info!(pid, %command, file, "worktree sweep killed pid");
            result.swept.push(SweptEntry {
                pid,
                command,
                warning: outcome.error.clone(),
            });
        }
        if let Some(error) = outcome.error {
            tracing::warn!(pid, file, %error, "worktree sweep could not signal entire tree");
        }
    }
}
