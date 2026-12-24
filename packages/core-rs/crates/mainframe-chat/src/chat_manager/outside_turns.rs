//! Turns another client of the same session wrote, such as the provider's CLI
//! in a terminal. The live view learns of them only from the transcript.
use super::*;
use crate::history_validation::{HistoryValidation, SeenTranscript};
use crate::message_cache::SharedHistory;
use crate::scheduled_work::pending;
use mainframe_types::sync::LockExt as _;
use mainframe_types::time::now_ms;

impl ChatManager {
    /// Reloads the cached history when the transcript gained messages the live
    /// view does not have. The chat's own turns are known from the read after
    /// each turn, so a reopen keeps their live rows.
    pub(super) async fn adopt_outside_turns(&self, chat_id: &str) {
        let Some(seen) = self.seen_transcript(chat_id) else {
            return;
        };
        if !self.settled_between_turns(chat_id)
            || self.validate_stamps(chat_id, &seen.validation).await
        {
            return;
        }
        // Those turns are shown once the timers of the live process are done.
        if self.is_chat_running(chat_id) && self.has_timers(chat_id) {
            return;
        }
        let Some(claim) = self.lifecycle.try_claim_offload(chat_id) else {
            return;
        };
        let Some((history, active_from)) = self.read_outside_turns(chat_id, seen).await else {
            return;
        };
        // The live process does not know those turns; the next send resumes with them.
        if self.is_chat_running(chat_id)
            && let Err(error) = self.lifecycle.try_stop_chat(chat_id).await
        {
            tracing::warn!(chat_id, %error, "the session did not stop; keeping its history");
            return;
        }
        self.finish_history_load(chat_id, history, active_from);
        drop(claim);
        tracing::info!(chat_id, "reloaded history written outside this session");
        self.event_handler
            .notify_chat_surface(crate::chat_surface::ChatSurfaceEvent::Resync {
                chat_id: chat_id.to_owned(),
            });
    }

    /// The history a changed transcript now holds, or `None` when it gained no
    /// finished turn. A read whose files were still being written leaves no
    /// validation; the next open looks again.
    async fn read_outside_turns(
        &self,
        chat_id: &str,
        seen: SeenTranscript,
    ) -> Option<(SharedHistory, usize)> {
        let (history, active_from) = self.read_history(chat_id).await.ok()?;
        let read = self.shared.history_cache.validation(chat_id)?;
        let shown = seen.validation.generation;
        // The live process can start a turn by itself while the files are read.
        if self.shown_generation(chat_id) != shown || !self.settled_between_turns(chat_id) {
            return None;
        }
        if history.last().map(|message| &message.id) == seen.newest.as_ref() {
            let validation = HistoryValidation {
                generation: shown,
                permission_free: true,
                ..read
            };
            let seen = SeenTranscript { validation, ..seen };
            self.shared.history_cache.mark_seen(chat_id, seen);
            return None;
        }
        // Codex reads as empty when its helper cannot start: keep what is shown.
        let active = &history[active_from.min(history.len())..];
        let finished = !active.is_empty() && !leaves_a_tool_open(chat_id, active);
        finished.then_some((history, active_from))
    }

    /// The transcript the live history is known to show, while nothing has
    /// changed that history since.
    fn seen_transcript(&self, chat_id: &str) -> Option<SeenTranscript> {
        let seen = self.shared.history_cache.seen.lock_recover();
        let seen = seen.get(chat_id).cloned()?;
        let shown = seen.validation.generation?;
        (seen.validation.permission_free && self.shown_generation(chat_id) == Some(shown))
            .then_some(seen)
    }

    fn shown_generation(&self, chat_id: &str) -> Option<u64> {
        self.shared.messages.lock_recover().generation(chat_id)
    }

    fn has_timers(&self, chat_id: &str) -> bool {
        let shown = self.shared.messages.lock_recover().shared(chat_id);
        shown.is_some_and(|messages| !pending(&messages, now_ms()).is_empty())
    }

    fn settled_between_turns(&self, chat_id: &str) -> bool {
        self.idle_history_eligible(chat_id)
            && self.shared.queued_for_chat(chat_id).is_empty()
            && self
                .shared
                .deps
                .idle_queue_list(chat_id)
                .is_ok_and(|queue| queue.is_empty())
            && self.shared.deps.tracker_list_live(chat_id).is_empty()
    }
}

/// Whether the other client's turn is still at work: its open call would come
/// back here as a permission request nobody can answer.
fn leaves_a_tool_open(chat_id: &str, active: &[ChatMessage]) -> bool {
    let mut restored = PermissionManager::default();
    restored.restore_pending_permission(chat_id, active);
    restored.has_pending(chat_id)
}
