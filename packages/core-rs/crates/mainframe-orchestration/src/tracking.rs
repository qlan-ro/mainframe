//! Which chats have an open task or report, so their events advance it.

use mainframe_types::orchestration::DelegatedTask;
use mainframe_types::sync::LockExt as _;

use crate::service::OrchestrationService;

impl OrchestrationService {
    pub(crate) fn track_child(&self, task: &DelegatedTask) {
        self.active_children
            .lock_recover()
            .insert(task.child_chat_id.clone(), task.id.clone());
    }

    pub(crate) fn untrack_child(&self, child_chat_id: &str) {
        self.active_children.lock_recover().remove(child_chat_id);
    }

    pub(crate) fn untrack_task(&self, task_id: &str) {
        self.active_children
            .lock_recover()
            .retain(|_, tracked| tracked != task_id);
    }

    pub(crate) fn tracked_task(&self, child_chat_id: &str) -> Option<String> {
        self.active_children
            .lock_recover()
            .get(child_chat_id)
            .cloned()
    }

    pub(crate) fn has_tracked_tasks(&self) -> bool {
        !self.active_children.lock_recover().is_empty()
    }

    pub(crate) fn tracked_tasks(&self) -> Vec<String> {
        self.active_children
            .lock_recover()
            .values()
            .cloned()
            .collect()
    }
}
