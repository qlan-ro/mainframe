use super::*;
use crate::history_validation::HistoryValidation;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    pub fn mark_initial_history_served(&self, chat_id: &str, validation: HistoryValidation) {
        self.shared.history_cache.mark_served(chat_id, validation);
    }

    /// Whether the chat is loaded (it has an active cell): its history, worktree
    /// baseline and scans have run.
    pub fn is_chat_loaded(&self, chat_id: &str) -> bool {
        self.shared.active_chats.contains_key(chat_id)
    }

    pub fn publish_initial_history_state(&self, chat_id: &str) {
        self.lifecycle.publish_resume_state(chat_id);
    }

    pub fn history_validation(&self, chat_id: &str) -> Option<HistoryValidation> {
        if !self.initial_history_eligible(chat_id) {
            return None;
        }
        let validation = self.shared.history_cache.validation(chat_id)?;
        validation.generation?;
        if !validation.permission_free {
            return None;
        }
        (validation.generation == self.shared.messages.lock_recover().generation(chat_id))
            .then_some(validation)
    }

    pub async fn validate_initial_history(
        &self,
        chat_id: &str,
        validation: &HistoryValidation,
    ) -> bool {
        if !validation.permission_free
            || !self.initial_history_eligible(chat_id)
            || self.shared.messages.lock_recover().get(chat_id).is_some()
        {
            return false;
        }
        self.validate_history(chat_id, validation).await
    }

    pub async fn validate_history(&self, chat_id: &str, validation: &HistoryValidation) -> bool {
        self.initial_history_eligible(chat_id) && self.validate_stamps(chat_id, validation).await
    }

    /// `validate_history` for a refresh: the chat may still have its CLI
    /// process, but no turn may be running.
    pub async fn validate_refreshed_history(
        &self,
        chat_id: &str,
        validation: &HistoryValidation,
    ) -> bool {
        self.idle_history_eligible(chat_id) && self.validate_stamps(chat_id, validation).await
    }

    async fn validate_stamps(&self, chat_id: &str, validation: &HistoryValidation) -> bool {
        if !validation.permission_free {
            return false;
        }
        if validation.generation.is_some()
            && validation.generation != self.shared.messages.lock_recover().generation(chat_id)
        {
            return false;
        }
        let Some(chat) = self.get_chat(chat_id) else {
            return false;
        };
        let Some(session) =
            crate::chat_manager::build_history_session(&self.shared.deps, &chat, chat_id)
        else {
            return false;
        };
        let context = self.shared.history_context(chat_id);
        HistorySnapshotCache::validate(session.as_ref(), context.as_deref(), validation).await
    }

    pub(super) fn initial_history_eligible(&self, chat_id: &str) -> bool {
        !self.is_chat_running(chat_id) && self.idle_history_eligible(chat_id)
    }

    /// A chat whose history may be cached from disk now: no turn in flight and
    /// nothing a restart would restore differently. Unlike the initial-history
    /// check it allows a live CLI process, which stays up between turns; the
    /// source stamps catch any write that lands during the read.
    pub(super) fn idle_history_eligible(&self, chat_id: &str) -> bool {
        self.idle_transcript(chat_id) && self.multi_segment_layout(chat_id).is_none()
    }

    /// Whether a composed chat's first window may come from its newest
    /// segments: the initial-history conditions without the single-segment
    /// one. Snapshots and persisted tails stay single-segment only, since
    /// their sources are one session's.
    pub(super) fn composed_window_eligible(&self, chat_id: &str) -> bool {
        !self.is_chat_running(chat_id) && self.idle_transcript(chat_id)
    }

    /// The chat's layout when it spans more than one segment.
    pub(super) fn multi_segment_layout(
        &self,
        chat_id: &str,
    ) -> Option<mainframe_types::segment::SegmentLayout> {
        self.shared
            .deps
            .segment_store()?
            .layout(chat_id)
            .filter(mainframe_types::segment::SegmentLayout::is_multi_segment)
    }

    /// No turn, maintenance, gate or fork in flight, on a durable transcript.
    fn idle_transcript(&self, chat_id: &str) -> bool {
        let Some(chat) = self.get_chat(chat_id) else {
            return false;
        };
        !self.is_chat_working(chat_id)
            && !self.shared.maintenance.active(chat_id)
            && !self.shared.permissions.lock_recover().has_pending(chat_id)
            && chat.process_state != Some(Some(mainframe_types::chat::ProcessState::Working))
            && !chat.temporary
            && !chat.vendor_session_ephemeral
            && self
                .shared
                .deps
                .get_pending_fork(chat_id)
                .is_ok_and(|fork| fork.is_none())
    }
}
