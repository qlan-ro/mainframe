//! Provider quiescence as the release condition for a queued prompt.
//!
//! A turn's end is not enough: background work can still be running, and its
//! completion makes the provider start a follow-up turn on its own. A prompt
//! written then is folded into that turn, which reads as steering. So a queued
//! prompt waits until the adapter reports [`InputQuiescence::Quiet`], and the
//! adapter wakes the drain through `SessionSink::on_quiescent` once its work
//! settles. Steering never consults this, not even from the queue.
use super::*;
use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};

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
    /// The worker grant it was queued under is gone; the head was removed.
    Cancelled,
}

impl ChatShared {
    pub(super) fn awaiting_queue_echo(&self, chat_id: &str, input: &QueuedInput) -> bool {
        self.active_queue_echoes
            .get(chat_id)
            .is_some_and(|echo| echo.uuid == input.uuid && echo.attempt == input.attempt)
    }

    pub(super) fn participates_in_dispatch(&self, chat_id: &str, input: &QueuedInput) -> bool {
        !input.parked
            && (input.participates_in_dispatch()
                || (input.delivery == DeliveryState::Unconfirmed
                    && self.awaiting_queue_echo(chat_id, input)))
    }
}

impl ChatManager {
    /// The queue head, when nothing (a pause, maintenance, an earlier
    /// unconfirmed write, the daemon stopping) stops it from going out.
    pub(super) fn dispatchable_head(
        &self,
        chat_id: &str,
    ) -> Result<Option<mainframe_db::idle_compaction_queue::QueuedInput>, SendError> {
        if self
            .shared
            .stopping
            .load(std::sync::atomic::Ordering::SeqCst)
        {
            return Ok(None);
        }
        let mut queue = self.shared.deps.idle_queue_list(chat_id)?;
        queue.retain(|input| self.shared.participates_in_dispatch(chat_id, input));
        if queue
            .iter()
            .any(|input| input.delivery == DeliveryState::Unconfirmed)
        {
            return Ok(None);
        }
        let overtakes = |input: &QueuedInput| {
            input.delivery.ready_to_dispatch()
                && input
                    .overtaking_uuid()
                    .is_some_and(|uuid| !self.shared.queue_input_paused(chat_id, Some(uuid)))
        };
        let priority = queue
            .iter()
            .position(|input| input.steered && overtakes(input))
            .or_else(|| queue.iter().position(overtakes));
        let head = priority
            .map(|index| queue.remove(index))
            .or_else(|| queue.into_iter().next());
        Ok(head.filter(|input| {
            input.delivery.ready_to_dispatch()
                && !self
                    .shared
                    .queue_input_paused(chat_id, input.overtaking_uuid())
                && !self.shared.maintenance.active(chat_id)
                && (input.steered
                    || self.shared.release_forced(chat_id, &input.uuid)
                    || !self.shared.plan_waits(chat_id))
        }))
    }

    /// Whether the provider is quiet enough that a prompt can start a turn of
    /// its own.
    pub(super) fn provider_quiescent(&self, chat_id: &str) -> bool {
        self.get_session_for_chat(chat_id)
            .is_none_or(|s| s.input_quiescence() == InputQuiescence::Quiet)
    }

    /// The dispatch-time recheck: quiet, or released by the user.
    pub(super) fn may_dispatch(&self, chat_id: &str, input: &QueuedInput) -> bool {
        input.steered
            || self.shared.release_forced(chat_id, &input.uuid)
            || self.get_session_for_chat(chat_id).is_none_or(|session| {
                input_quiescence(session.as_ref(), input) == InputQuiescence::Quiet
            })
    }

    /// The chat's running turn holds the head. A turn whose completion is
    /// lost would hold it forever, so the head still gets a hold and its
    /// recheck; it surfaces only while the provider reports no work, since
    /// a long turn the provider still runs is not stuck.
    pub(super) fn watch_turn_hold(&self, chat_id: &str) -> Result<(), SendError> {
        if let Some(head) = self.dispatchable_head(chat_id)?
            && head.task_result_title().is_none()
        {
            let provider_idle = self
                .get_session_for_chat(chat_id)
                .is_none_or(|s| input_quiescence(s.as_ref(), &head) != InputQuiescence::Busy);
            self.note_hold(chat_id, &head.uuid, provider_idle);
        }
        Ok(())
    }

    pub(super) fn queue_gate(
        &self,
        chat_id: &str,
        session: &dyn AdapterSession,
        input: &QueuedInput,
    ) -> QueueGate {
        let uuid = &input.uuid;
        if !session.ready_for_input() {
            return QueueGate::Wait(None);
        }
        if self.shared.release_forced(chat_id, uuid) {
            return QueueGate::Release;
        }
        if input.steered {
            self.end_hold(chat_id, uuid);
            return QueueGate::Release;
        }
        match input_quiescence(session, input) {
            InputQuiescence::Quiet => {
                self.end_hold(chat_id, uuid);
                QueueGate::Release
            }
            InputQuiescence::Busy => {
                info!(chat_id, uuid, state = "busy", "queued message held");
                if input.task_result_title().is_none() {
                    self.note_hold(chat_id, uuid, true);
                }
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

fn input_quiescence(session: &dyn AdapterSession, input: &QueuedInput) -> InputQuiescence {
    if input.overtaking_uuid().is_some() {
        session.turn_quiescence()
    } else {
        session.input_quiescence()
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
