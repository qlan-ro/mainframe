//! What a chat still has going on, for whoever must leave it alone until it rests.
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_types::seam_error::SeamError;
use mainframe_types::sync::LockExt as _;

fn delegates(chat: &Chat) -> bool {
    let orchestration = &chat.orchestration;
    orchestration.has_running_delegated_task || !orchestration.active_child_ids.is_empty()
}

impl ChatShared {
    /// What a chat's row shows as working, side chat or not.
    pub(super) fn shows_work(&self, chat: &Chat) -> bool {
        let live = self.deps.tracker_list_live(&chat.id);
        is_working(chat) || delegates(chat) || shared::background_works(&live)
    }

    fn turn_running(&self, chat: &Chat) -> bool {
        self.active(&chat.id).map_or(is_working(chat), |cell| {
            let active = cell.lock_recover();
            is_working(&active.chat)
                || active.turn_started_at.is_some()
                || active.running_since_ms.is_some()
        })
    }

    /// A provider's own agents and terminals outlive the turn that started them.
    fn provider_works(&self, chat_id: &str) -> bool {
        let session = self
            .active(chat_id)
            .and_then(|cell| cell.lock_recover().session.clone());
        session.is_some_and(|session| {
            session.is_spawned() && session.work_quiescence() != InputQuiescence::Quiet
        })
    }

    fn waits_for_person(&self, chat_id: &str) -> bool {
        self.permissions.lock_recover().has_pending(chat_id)
            || self.credential_chats().contains(chat_id)
            || self.orchestration.computer_waiting(chat_id).is_some()
    }

    /// What keeps the chat from resting, or `None` when nothing runs, waits,
    /// is delegated or is queued in it. A queue that can't be read is an error,
    /// never an empty queue. Asked in the order work moves on, from a task to
    /// its result, the queue and a turn, so none slips by between two answers.
    pub(crate) fn open_work(&self, chat: &Chat) -> Result<Option<&'static str>, SeamError> {
        let id = &chat.id;
        Ok(if self.maintenance.active(id) {
            Some("compacting")
        } else if delegates(chat) {
            Some("delegated work")
        } else if chat.orchestration.awaits_report {
            Some("a started session")
        } else if chat.orchestration.owed_result || !self.orchestration.agent_outbox(id).is_empty()
        {
            Some("undelivered results")
        } else if !self.queued_for_chat(id).is_empty() || !self.deps.idle_queue_list(id)?.is_empty()
        {
            Some("queued messages")
        } else if self.turn_running(chat) {
            Some("working")
        } else if self.waits_for_person(id) {
            Some("pending request")
        } else if !self.deps.tracker_list_live(id).is_empty() || self.provider_works(id) {
            Some("background tasks")
        } else {
            None
        })
    }
}
