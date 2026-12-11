//! Stopping every task of a chat that is going away.

use std::path::Path;

use mainframe_types::background_task::BackgroundTask;

use super::sweep::{SweptEntry, sweep_worktree};
use super::{KillError, KillOutcome, SessionLike, Via, mark_stopped, stop_task};
use crate::spool_root::spool_root;
use crate::tracker::BackgroundTaskTracker;

pub struct KillTasksForChatArgs<'a> {
    pub chat_id: &'a str,
    /// When set, also signal every writer of a spool file under this
    /// worktree's encoded directory, tracked or not.
    pub worktree_path: Option<&'a str>,
    pub session: Option<&'a dyn SessionLike>,
    pub tracker: &'a BackgroundTaskTracker,
}

#[derive(Debug, Default, PartialEq, Eq)]
pub(super) struct KillTasksForChatResult {
    pub(super) killed: Vec<(String, KillOutcome)>,
    pub(super) failed: Vec<(String, KillError)>,
    pub(super) swept: Vec<SweptEntry>,
}

/// Stop every running task of the chat and mark each stopped, then sweep the
/// worktree's spool directory if one is given. What could not be stopped is
/// logged: the caller is discarding the chat either way.
pub async fn kill_tasks_for_chat(args: KillTasksForChatArgs<'_>) {
    let chat_id = args.chat_id;
    let result = kill_tasks_for_chat_under(args, &spool_root()).await;
    if !result.failed.is_empty() {
        tracing::warn!(chat_id, failed = ?result.failed, "some background tasks could not be stopped");
    }
    if !result.swept.is_empty() {
        tracing::info!(chat_id, swept = ?result.swept, "worktree sweep killed extras");
    }
}

pub(super) async fn kill_tasks_for_chat_under(
    args: KillTasksForChatArgs<'_>,
    spool_root: &Path,
) -> KillTasksForChatResult {
    let mut result = KillTasksForChatResult::default();
    for task in args.tracker.list_live(args.chat_id) {
        if task.recovered != Some(true) {
            kill_task(&args, task, &mut result).await;
        }
    }
    if let Some(worktree_path) = args.worktree_path {
        result.swept = sweep_worktree(args.tracker, args.chat_id, worktree_path, spool_root).await;
    }
    result
}

async fn kill_task(
    args: &KillTasksForChatArgs<'_>,
    task: BackgroundTask,
    result: &mut KillTasksForChatResult,
) {
    match stop_task(args.tracker, args.chat_id, &task, args.session).await {
        Ok(outcome) => {
            // The chat is going away, so don't wait for the CLI's notification.
            if outcome.via == Via::StopTask {
                mark_stopped(args.tracker, args.chat_id, &task.id, "killed via stop_task");
            }
            result.killed.push((task.id, outcome));
        }
        Err(error) => result.failed.push((task.id, error)),
    }
}
