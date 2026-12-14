//! What goes into the tracker and what it broadcasts.

use mainframe_types::background_task::{
    BackgroundTask, BackgroundTaskStatus, BackgroundTaskToolName, BackgroundTaskUsage,
    BackgroundWorkKind,
};

/// Broadcast payload for the `background_task.started` / `.updated` / `.ended`
/// events, each carrying the chat id and the task. `Abandoned` is an end
/// nobody reported: the provider went away, so the task is recorded as
/// stopped without knowing whether it did.
#[derive(Debug, Clone)]
pub enum TaskEvent {
    Started {
        chat_id: String,
        task: BackgroundTask,
    },
    Updated {
        chat_id: String,
        task: BackgroundTask,
    },
    Ended {
        chat_id: String,
        task: BackgroundTask,
    },
    Abandoned {
        chat_id: String,
        task: BackgroundTask,
    },
}

/// The fields of a [`BackgroundTask`] its producer knows when the task starts.
#[derive(Debug, Clone)]
pub struct TaskSeed {
    pub id: String,
    pub kind: BackgroundWorkKind,
    pub tool_name: BackgroundTaskToolName,
    pub tool_use_id: String,
    pub command: String,
    pub description: String,
    /// Set for a `local_workflow` task_type; carried onto the started
    /// `BackgroundTask` so `run_id` (learned later) has a name to sit beside.
    pub workflow_name: Option<String>,
}

/// The terminal-transition update passed to [`BackgroundTaskTracker::end`].
/// `status` is a terminal status (anything but `Running`).
#[derive(Debug, Clone)]
pub struct TerminalUpdate {
    pub status: BackgroundTaskStatus,
    pub output_path: String,
    pub summary: String,
    pub usage: Option<BackgroundTaskUsage>,
}

impl TerminalUpdate {
    /// A stop Mainframe records itself, with no output path or usage to add.
    pub fn stopped(summary: &str) -> Self {
        Self {
            status: BackgroundTaskStatus::Stopped,
            output_path: String::new(),
            summary: summary.to_string(),
            usage: None,
        }
    }
}
