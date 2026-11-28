//! Provider quiescence as the release condition for a queued prompt.
//!
//! A turn's end is not enough: background work can still be running, and its
//! completion makes the provider start a follow-up turn on its own. A prompt
//! written then is folded into that turn, which reads as steering. So a queued
//! prompt waits until the adapter reports [`InputQuiescence::Quiet`], and the
//! adapter wakes the drain through `SessionSink::on_quiescent` once its work
//! settles. Steering never consults this.
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;

const RECHECK_MIN: std::time::Duration = std::time::Duration::from_millis(10);
const RECHECK_MAX: std::time::Duration = std::time::Duration::from_millis(250);

/// What the drain does with the queue head.
pub(super) enum QueueGate {
    Release,
    /// Leave the prompt queued; the adapter's wake drains it later.
    Hold,
    /// Check again: after this long when the provider is settling, or on the
    /// readiness poll (bounded by the drain deadline) when it is `None`.
    Wait(Option<std::time::Duration>),
}

impl ChatManager {
    /// The queue head, when nothing (a pause, maintenance, an earlier
    /// unconfirmed write) stops it from going out.
    pub(super) fn dispatchable_head(
        &self,
        chat_id: &str,
    ) -> Result<Option<mainframe_db::idle_compaction_queue::QueuedInput>, SendError> {
        let head = self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .into_iter()
            .next();
        Ok(head.filter(|input| {
            input.delivery.ready_to_dispatch()
                && !self.shared.queue_pauses.contains_key(chat_id)
                && !self.shared.maintenance.active(chat_id)
        }))
    }

    /// Whether the provider is quiet enough that a prompt can start a turn of
    /// its own.
    pub(super) fn provider_quiescent(&self, chat_id: &str) -> bool {
        self.get_session_for_chat(chat_id)
            .is_none_or(|s| s.input_quiescence() == InputQuiescence::Quiet)
    }

    /// The dispatch-time recheck: quiet, or released by the user.
    pub(super) fn may_dispatch(&self, chat_id: &str, uuid: &str) -> bool {
        self.shared.release_forced(chat_id, uuid) || self.provider_quiescent(chat_id)
    }

    /// The chat's running turn holds the head. A turn whose completion is
    /// lost would hold it forever, so the head still gets a hold and its
    /// recheck; it surfaces only while the provider reports no work, since
    /// a long turn the provider still runs is not stuck.
    pub(super) fn watch_turn_hold(&self, chat_id: &str) -> Result<(), SendError> {
        if let Some(head) = self.dispatchable_head(chat_id)? {
            let provider_idle = self
                .get_session_for_chat(chat_id)
                .is_none_or(|s| s.input_quiescence() != InputQuiescence::Busy);
            self.note_hold(chat_id, &head.uuid, provider_idle);
        }
        Ok(())
    }

    pub(super) fn queue_gate(
        &self,
        chat_id: &str,
        session: &dyn AdapterSession,
        uuid: &str,
    ) -> QueueGate {
        if !session.ready_for_input() {
            return QueueGate::Wait(None);
        }
        if self.shared.release_forced(chat_id, uuid) {
            return QueueGate::Release;
        }
        match session.input_quiescence() {
            InputQuiescence::Quiet => {
                self.end_hold(chat_id, uuid);
                QueueGate::Release
            }
            InputQuiescence::Busy => {
                info!(chat_id, uuid, state = "busy", "queued message held");
                self.note_hold(chat_id, uuid, true);
                QueueGate::Hold
            }
            InputQuiescence::Settling(after) => {
                info!(
                    chat_id,
                    uuid,
                    state = "settling",
                    recheck_ms = after.as_millis() as u64,
                    "queued message held"
                );
                // Poll: the follow-up turn usually starts or the window ends
                // well before `after`, and a wake cannot cut a sleep short.
                QueueGate::Wait(Some(after.clamp(RECHECK_MIN, RECHECK_MAX)))
            }
        }
    }
}

impl ChatShared {
    /// The adapter reported that its work settled: deliver what the queue held.
    pub(crate) fn wake_quiescent_queue(&self, chat_id: &str) {
        if self
            .deps
            .idle_queue_list(chat_id)
            .is_ok_and(|queue| !queue.is_empty())
        {
            tracing::debug!(chat_id, "provider quiescent, draining queue");
            self.schedule_maintenance_drain(chat_id);
        }
    }
}

#[cfg(test)]
#[path = "maintenance_queue_quiescence_tests.rs"]
pub(in crate::chat_manager) mod tests;
