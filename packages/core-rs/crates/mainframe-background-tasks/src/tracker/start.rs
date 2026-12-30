//! Recording a task that starts, and the move to the background of a task
//! its launching call was waiting on.

use mainframe_types::background_task::{BackgroundTask, BackgroundTaskStatus};
use mainframe_types::time::now_ms;

use super::{BackgroundTaskTracker, TaskEvent, TaskSeed};

impl BackgroundTaskTracker {
    /// Record a task as running apart from the turn. A second start of a task
    /// that is still running (the CLI re-registers tasks on resume) keeps its
    /// original `started_at`, last output line and workflow run, and emits
    /// `Updated` instead of `Started`.
    pub fn start(&self, chat_id: &str, seed: TaskSeed, output_path: String) -> BackgroundTask {
        self.place(chat_id, seed, output_path, false)
    }

    /// [`start`](Self::start) for a task its launching call waits on.
    pub fn start_foreground(
        &self,
        chat_id: &str,
        seed: TaskSeed,
        output_path: String,
    ) -> BackgroundTask {
        self.place(chat_id, seed, output_path, true)
    }

    /// A running task its launching call waited on now runs apart from the
    /// turn. Emits `Updated`; any other task is left alone.
    pub fn move_to_background(&self, chat_id: &str, task_id: &str) {
        let Some(mut chat) = self.by_chat.get_mut(chat_id) else {
            return;
        };
        let Some(task) = chat
            .get_mut(task_id)
            .filter(|task| task.foreground && task.status == BackgroundTaskStatus::Running)
        else {
            return;
        };
        task.foreground = false;
        let task = task.clone();
        self.emit(TaskEvent::Updated {
            chat_id: chat_id.to_string(),
            task,
        });
    }

    /// The port a running task listens on, `None` once it stopped listening.
    /// Emits `Updated` when that changed.
    pub(crate) fn set_port(&self, chat_id: &str, task_id: &str, port: Option<u16>) {
        let Some(mut chat) = self.by_chat.get_mut(chat_id) else {
            return;
        };
        let Some(task) = chat
            .get_mut(task_id)
            .filter(|task| task.port != port && task.status == BackgroundTaskStatus::Running)
        else {
            return;
        };
        task.port = port;
        let task = task.clone();
        self.emit(TaskEvent::Updated {
            chat_id: chat_id.to_string(),
            task,
        });
    }

    fn place(
        &self,
        chat_id: &str,
        seed: TaskSeed,
        output_path: String,
        foreground: bool,
    ) -> BackgroundTask {
        let mut chat = self.by_chat.entry(chat_id.to_string()).or_default();
        let mut task = BackgroundTask {
            id: seed.id,
            kind: seed.kind,
            tool_name: seed.tool_name,
            tool_use_id: seed.tool_use_id,
            command: seed.command,
            description: seed.description,
            output_path: Some(output_path),
            started_at: now_ms(),
            ended_at: None,
            status: BackgroundTaskStatus::Running,
            last_output_line: None,
            summary: None,
            usage: None,
            recovered: None,
            foreground,
            workflow_name: seed.workflow_name,
            run_id: None,
            port: None,
        };
        let running = chat
            .get(&task.id)
            .filter(|existing| existing.status == BackgroundTaskStatus::Running);
        let resumed = running.is_some();
        if let Some(existing) = running {
            task.started_at = existing.started_at;
            task.last_output_line.clone_from(&existing.last_output_line);
            task.run_id.clone_from(&existing.run_id);
            task.port = existing.port;
            task.workflow_name = task
                .workflow_name
                .or_else(|| existing.workflow_name.clone());
        }
        chat.insert(task.id.clone(), task.clone());
        let started = task.clone();
        let chat_id = chat_id.to_string();
        self.emit(if resumed {
            TaskEvent::Updated { chat_id, task }
        } else {
            TaskEvent::Started { chat_id, task }
        });
        started
    }
}
