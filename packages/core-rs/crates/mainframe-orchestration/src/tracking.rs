//! Which chats have an open task or report, so their events advance it.

use mainframe_types::orchestration::DelegatedTask;
use mainframe_types::sync::LockExt as _;

use crate::service::OrchestrationService;

pub(crate) struct TrackedTask {
    task_id: String,
    /// Kept for when the row is gone: its parent still shows that it waits.
    parent_chat_id: String,
}

impl OrchestrationService {
    pub(crate) fn track_child(&self, task: &DelegatedTask) {
        let tracked = TrackedTask {
            task_id: task.id.clone(),
            parent_chat_id: task.parent_chat_id.clone(),
        };
        self.active_children
            .lock_recover()
            .insert(task.child_chat_id.clone(), tracked);
    }

    pub(crate) fn untrack_child(&self, child_chat_id: &str) {
        self.active_children.lock_recover().remove(child_chat_id);
    }

    /// Drops a task whose row is gone and returns the parents that waited for it.
    pub(crate) fn untrack_task(&self, task_id: &str) -> Vec<String> {
        self.active_children
            .lock_recover()
            .extract_if(|_, tracked| tracked.task_id == task_id)
            .map(|(_, tracked)| tracked.parent_chat_id)
            .collect()
    }

    pub(crate) fn tracked_task(&self, child_chat_id: &str) -> Option<String> {
        self.active_children
            .lock_recover()
            .get(child_chat_id)
            .map(|tracked| tracked.task_id.clone())
    }

    pub(crate) fn has_tracked_tasks(&self) -> bool {
        !self.active_children.lock_recover().is_empty()
    }

    pub(crate) fn tracked_tasks(&self) -> Vec<String> {
        self.active_children
            .lock_recover()
            .values()
            .map(|tracked| tracked.task_id.clone())
            .collect()
    }
}
