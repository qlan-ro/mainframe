//! The in-memory record of every chat's background tasks.

use std::collections::HashMap;
use std::collections::hash_map::Entry;
use std::sync::Arc;

use dashmap::{DashMap, DashSet};
use mainframe_runtime::ResolvedPath;
use tokio::sync::broadcast;

use mainframe_types::background_task::{BackgroundTask, BackgroundTaskStatus, BackgroundWorkKind};
use mainframe_types::time::now_ms;

use crate::process::{OsProcesses, ProcessOps};

mod changes;
mod start;

pub use changes::{TaskEvent, TaskSeed, TerminalUpdate};

const EVENT_CHANNEL_CAPACITY: usize = 1024;

pub struct BackgroundTaskTracker {
    processes: Arc<dyn ProcessOps>,
    emitter: broadcast::Sender<TaskEvent>,
    by_chat: DashMap<String, HashMap<String, BackgroundTask>>,
    /// Spool files of tasks from before a restart. They outlive their chat's
    /// entries so a worktree sweep keeps sparing them.
    recovered_outputs: DashSet<String>,
}

impl std::fmt::Debug for BackgroundTaskTracker {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BackgroundTaskTracker")
            .field("by_chat", &self.by_chat)
            .finish_non_exhaustive()
    }
}

impl Default for BackgroundTaskTracker {
    fn default() -> Self {
        Self::new()
    }
}

impl BackgroundTaskTracker {
    pub fn new() -> Self {
        let path = std::env::var("PATH").unwrap_or_default();
        Self::with_processes(Arc::new(OsProcesses::new(ResolvedPath::from_value(path))))
    }

    /// Run `lsof`, `pgrep` and `ps` from `path` instead of the daemon's own
    /// `PATH`.
    pub fn with_resolved_path(mut self, path: ResolvedPath) -> Self {
        self.processes = Arc::new(OsProcesses::new(path));
        self
    }

    pub(crate) fn with_processes(processes: Arc<dyn ProcessOps>) -> Self {
        let (emitter, _rx) = broadcast::channel(EVENT_CHANNEL_CAPACITY);
        BackgroundTaskTracker {
            processes,
            emitter,
            by_chat: DashMap::new(),
            recovered_outputs: DashSet::new(),
        }
    }

    pub(crate) fn processes(&self) -> &dyn ProcessOps {
        self.processes.as_ref()
    }

    /// Subscribe to `background_task.started` / `.updated` / `.ended` events.
    pub fn subscribe(&self) -> broadcast::Receiver<TaskEvent> {
        self.emitter.subscribe()
    }

    /// Move a running task to a terminal status and emit `Ended`. Returns
    /// `None` for an unknown task. A task that is already terminal is
    /// returned unchanged and emits nothing, so concurrent ends (a CLI
    /// notification racing the liveness sweep or a kill) produce one event.
    pub fn end(
        &self,
        chat_id: &str,
        task_id: &str,
        update: TerminalUpdate,
    ) -> Option<BackgroundTask> {
        self.finish(chat_id, task_id, update, false)
    }

    fn finish(
        &self,
        chat_id: &str,
        task_id: &str,
        update: TerminalUpdate,
        abandoned: bool,
    ) -> Option<BackgroundTask> {
        let mut chat = self.by_chat.get_mut(chat_id)?;
        let task = chat.get_mut(task_id)?;
        if task.status != BackgroundTaskStatus::Running {
            return Some(task.clone());
        }
        task.status = update.status;
        // A late notification may omit the path; keep the one recorded at start.
        if !update.output_path.is_empty() {
            task.output_path = Some(update.output_path);
        }
        task.summary = Some(update.summary);
        task.usage = update.usage;
        task.ended_at = Some(now_ms());
        let ended = task.clone();
        let (chat_id, task) = (chat_id.to_string(), ended.clone());
        self.emit(if abandoned {
            TaskEvent::Abandoned { chat_id, task }
        } else {
            TaskEvent::Ended { chat_id, task }
        });
        Some(ended)
    }

    /// Learned from the `Workflow` tool result, after `start` already seeded
    /// the task with `run_id: None`. No-op when the task is unknown or
    /// already carries this `run_id`. `workflow_name` fills in only when the
    /// task doesn't already carry one — `task_started` may have preceded the
    /// CLI naming its own workflow.
    pub fn link_run_id(
        &self,
        chat_id: &str,
        task_id: &str,
        run_id: &str,
        workflow_name: Option<String>,
    ) {
        let Some(mut chat) = self.by_chat.get_mut(chat_id) else {
            return;
        };
        let Some(task) = chat.get_mut(task_id) else {
            return;
        };
        if task.run_id.as_deref() == Some(run_id) {
            return;
        }
        task.run_id = Some(run_id.to_string());
        if task.workflow_name.is_none() {
            task.workflow_name = workflow_name;
        }
        let updated = task.clone();
        self.emit(TaskEvent::Updated {
            chat_id: chat_id.to_string(),
            task: updated,
        });
    }

    /// Insert a fully-formed task from reconciliation and emit `Started` for
    /// a running task or `Ended` for a terminal one. A task the tracker
    /// already knows is left alone: what the CLI reported since boot is newer
    /// than what its spool file shows.
    pub fn adopt(&self, chat_id: &str, task: BackgroundTask) {
        let mut chat = self.by_chat.entry(chat_id.to_string()).or_default();
        let Entry::Vacant(slot) = chat.entry(task.id.clone()) else {
            return;
        };
        if task.recovered == Some(true)
            && let Some(path) = &task.output_path
        {
            self.recovered_outputs.insert(path.clone());
        }
        slot.insert(task.clone());
        let chat_id = chat_id.to_string();
        self.emit(if task.status == BackgroundTaskStatus::Running {
            TaskEvent::Started { chat_id, task }
        } else {
            TaskEvent::Ended { chat_id, task }
        });
    }

    pub fn get(&self, chat_id: &str, task_id: &str) -> Option<BackgroundTask> {
        self.by_chat.get(chat_id)?.get(task_id).cloned()
    }

    pub fn list(&self, chat_id: &str) -> Vec<BackgroundTask> {
        self.by_chat
            .get(chat_id)
            .map(|chat| chat.values().cloned().collect())
            .unwrap_or_default()
    }

    /// Running tasks only — the chat's live background-activity set.
    pub fn list_live(&self, chat_id: &str) -> Vec<BackgroundTask> {
        self.list(chat_id)
            .into_iter()
            .filter(|t| t.status == BackgroundTaskStatus::Running)
            .collect()
    }

    /// Every chat's running shell tasks, the ones liveness can probe.
    pub(crate) fn running_bash(&self) -> Vec<(String, BackgroundTask)> {
        let mut running = Vec::new();
        for chat in &self.by_chat {
            let tasks = chat.values().filter(|task| is_running_bash(task));
            running.extend(tasks.map(|task| (chat.key().clone(), task.clone())));
        }
        running
    }

    pub(crate) fn has_running_bash(&self) -> bool {
        self.by_chat
            .iter()
            .any(|chat| chat.values().any(is_running_bash))
    }

    pub(crate) fn is_recovered_output(&self, path: &str) -> bool {
        self.recovered_outputs.contains(path)
    }

    /// Whether a running task of a chat other than `chat_id` spools to `path`.
    pub(crate) fn is_output_of_another_chat(&self, chat_id: &str, path: &str) -> bool {
        let spools_here = |task: &BackgroundTask| {
            task.status == BackgroundTaskStatus::Running
                && task.output_path.as_deref() == Some(path)
        };
        self.by_chat
            .iter()
            .any(|chat| chat.key() != chat_id && chat.values().any(spools_here))
    }

    /// Forget a deleted chat's tasks without ending them.
    pub fn remove_chat(&self, chat_id: &str) {
        self.by_chat.remove(chat_id);
    }

    /// Whether a running task belongs to the chat's own CLI process, not to one
    /// from before a daemon restart.
    pub fn has_session_tasks(&self, chat_id: &str) -> bool {
        self.list_live(chat_id)
            .iter()
            .any(|task| task.recovered != Some(true))
    }

    /// Record every running task of a chat whose CLI process ended as
    /// stopped, so orphaned entries do not pin the working indicator. Nobody
    /// reported how they ended, so each emits `Abandoned`. Recovered tasks
    /// belong to no CLI process and keep running.
    pub fn end_all_running(&self, chat_id: &str) {
        let ended = TerminalUpdate::stopped("session ended");
        for task in self.list_live(chat_id) {
            if task.recovered != Some(true) {
                self.finish(chat_id, &task.id, ended.clone(), true);
            }
        }
    }

    /// Broadcast an event. Callers emit while still holding the chat's map
    /// entry, so a chat's events go out in the order its state changed;
    /// `send` never blocks and takes no map lock. A send fails only when
    /// nobody is subscribed, which is not an error for a broadcast.
    fn emit(&self, event: TaskEvent) {
        let _ = self.emitter.send(event);
    }
}

fn is_running_bash(task: &BackgroundTask) -> bool {
    task.kind == BackgroundWorkKind::Bash && task.status == BackgroundTaskStatus::Running
}

#[cfg(test)]
#[path = "tracker_tests.rs"]
mod tests;
