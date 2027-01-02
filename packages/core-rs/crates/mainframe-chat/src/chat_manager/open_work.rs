//! What a chat still has going on, for whoever must leave it alone until it rests.
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_types::seam_error::SeamError;
use mainframe_types::sync::LockExt as _;
use mainframe_types::time::now_ms;

fn delegates(chat: &Chat) -> bool {
    let orchestration = &chat.orchestration;
    orchestration.has_running_delegated_task || !orchestration.active_child_ids.is_empty()
}

/// Whether an agent started the chat and the person never wrote in it.
pub(crate) fn is_agents_own(chat: &Chat) -> bool {
    chat.orchestration.created_by_chat_id.is_some()
        && chat.last_written_at.is_none()
        && !chat.temporary
}

impl ChatShared {
    /// Whether a session an agent started is over for everyone: its result is
    /// out, nothing runs or waits in it, and the person neither wrote in it nor
    /// has it open. A failed one is not, as Codex keeps its error row only in
    /// memory. Read from the store, since a report never reaches the live cell.
    pub(crate) fn is_agents_finished(&self, chat_id: &str) -> Result<bool, SeamError> {
        let Some(chat) = self.deps.chats_get(chat_id)?.filter(is_agents_own) else {
            return Ok(false);
        };
        Ok(chat.failed_at.is_none()
            && !chat.orchestration.owes_result
            && !self.is_viewed(chat_id)
            && !self.has_timers(chat_id)
            && self.open_work(&chat)?.is_none())
    }

    /// Whether the chat's agent set a timer, which ends with its process.
    pub(crate) fn has_timers(&self, chat_id: &str) -> bool {
        !self.timers(chat_id).is_empty()
    }

    fn timers(&self, chat_id: &str) -> Vec<String> {
        let shown = self.messages.lock_recover().shared(chat_id);
        shown.map_or_else(Vec::new, |messages| {
            crate::scheduled_work::pending(&messages, now_ms())
        })
    }

    /// The titles of the timers that wait in the session running now.
    pub(super) fn live_timers(&self, chat_id: &str) -> Vec<String> {
        match self.session_work(chat_id) {
            Some(_) => self.timers(chat_id),
            None => Vec::new(),
        }
    }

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
    fn session_work(&self, chat_id: &str) -> Option<InputQuiescence> {
        let cell = self.active(chat_id)?;
        let session = cell.lock_recover().session.clone()?;
        session.is_spawned().then(|| session.work_quiescence())
    }

    fn provider_works(&self, chat_id: &str) -> bool {
        let work = self.session_work(chat_id);
        work.is_some_and(|work| work != InputQuiescence::Quiet)
    }

    /// Commands and agents that end with the chat's session. One recovered after
    /// a restart runs on by itself.
    pub(crate) fn has_own_tasks(&self, chat_id: &str) -> bool {
        let live = self.deps.tracker_list_live(chat_id);
        live.iter().any(|task| task.recovered != Some(true))
    }

    /// [`Self::has_own_tasks`], or work only the provider session knows about.
    pub(crate) fn has_background_work(&self, chat_id: &str) -> bool {
        self.has_own_tasks(chat_id) || self.session_work(chat_id) == Some(InputQuiescence::Busy)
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
        } else if self.has_own_tasks(id) || self.provider_works(id) {
            Some("background tasks")
        } else {
            None
        })
    }
}
