//! Prompts a Stop parked because nobody waited to hear of their withdrawal
//! (their sender's socket closed). Each stays queued, shown as stopped on
//! every device, and never goes out on its own or holds another row back.
//! Resume sends it, an edit keeps it parked, Remove deletes it, and its
//! sender's retry takes it back with the edits.
use super::maintenance_queue_edit::{MaintenanceEdit, QueueEdit};
use super::*;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::sync::LockExt as _;

/// A parked row's own pause reason.
const STOPPED: &str = "Stopped";

impl ChatShared {
    /// The chat's queued refs, oldest-first (enqueue order): `queue_state`
    /// snapshots render in this order, so it is part of the wire contract. A
    /// parked row keeps its own reason. A steer the queue cannot send on is
    /// shown as an ordinary row, with what the user can do about it; one it
    /// only holds back says what it waits for.
    pub(crate) fn queued_for_chat(&self, chat_id: &str) -> Vec<QueuedMessageRef> {
        let pause = self
            .queue_pauses
            .get(chat_id)
            .map(|reason| (reason.value().clone(), None))
            .or_else(|| Some((self.surfaced_hold(chat_id)?, Some(true))));
        let (pause, held_by_work) = pause.unzip();
        let mut rows: Vec<_> = self
            .queued_refs
            .lock_recover()
            .iter()
            .filter(|r| r.chat_id == chat_id)
            .cloned()
            .collect();
        for row in &mut rows {
            if row.steered.is_some() {
                let stored = self.stored_delivery(chat_id, &row.uuid);
                if row.delivery.is_some()
                    || row.pause_reason.is_some()
                    || (stored.is_some() && pause.is_some())
                {
                    row.steered = None;
                } else if stored == Some(DeliveryState::Pending) {
                    row.pause_reason = Some(self.steer_waits_for(chat_id).to_owned());
                }
            }
            if row.steered.is_none() && row.pause_reason.is_none() {
                row.pause_reason = pause.clone();
                row.held_by_work = held_by_work.flatten();
            }
        }
        rows
    }

    fn steer_waits_for(&self, chat_id: &str) -> &'static str {
        if self.maintenance.active(chat_id) {
            "Waiting for compaction to finish"
        } else {
            "Waiting for the agent to finish"
        }
    }

    /// Whether Mainframe's own queue holds `uuid`, rather than the provider.
    pub(crate) fn queue_stores(&self, chat_id: &str, uuid: &str) -> bool {
        self.stored_delivery(chat_id, uuid).is_some()
    }

    fn stored_delivery(&self, chat_id: &str, uuid: &str) -> Option<DeliveryState> {
        let rows = self.deps.idle_queue_list(chat_id).ok()?;
        let row = rows.into_iter().find(|row| row.uuid == uuid)?;
        Some(row.delivery)
    }

    /// The ref of a row restored from the store.
    pub(crate) fn restored_ref(&self, chat_id: &str, input: &QueuedInput) -> QueuedMessageRef {
        let mut row = input.queued_ref(chat_id);
        row.delivery = self.queued_contexts.delivery_label(chat_id, input);
        row.pause_reason = input.parked.then(|| STOPPED.to_owned());
        row
    }

    fn show_parked(&self, uuid: &str, parked: bool) {
        let mut refs = self.queued_refs.lock_recover();
        for row in refs.iter_mut().filter(|row| row.uuid == uuid) {
            row.pause_reason = parked.then(|| STOPPED.to_owned());
        }
    }
}

impl ChatManager {
    /// Parks a held prompt for the user. One the app's queue does not hold
    /// is withdrawn instead: a CLI-held queue cannot keep it from going out.
    pub async fn park_prompt(&self, chat_id: &str, message_id: &str) -> Result<(), SendError> {
        if self.park_queued_input(chat_id, message_id).await? == MaintenanceEdit::NotQueued {
            return self.withdraw_prompt(chat_id, message_id).await;
        }
        Ok(())
    }

    /// Takes back a parked prompt for its sender's retry, as
    /// [`Self::withdraw_prompt`] does. `false` when it is no longer parked:
    /// Resume sent it, or it left the queue.
    pub async fn reclaim_prompt(&self, chat_id: &str, message_id: &str) -> Result<bool, SendError> {
        let edit = QueueEdit::Reclaim;
        let reclaimed = self.edit_maintenance_input(chat_id, message_id, edit);
        Ok(matches!(reclaimed.await?, MaintenanceEdit::Taken(_)))
    }

    async fn park_queued_input(
        &self,
        chat_id: &str,
        message_id: &str,
    ) -> Result<MaintenanceEdit, SendError> {
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        let queue = self.shared.deps.idle_queue_list(chat_id)?;
        let Some(mut input) = queue
            .into_iter()
            .find(|input| input.message.id == message_id)
        else {
            return Ok(MaintenanceEdit::NotQueued);
        };
        if input.parked {
            return Ok(MaintenanceEdit::Done);
        }
        let armed = self.shared.with_queue_write_gate(chat_id, |gate| {
            if gate.write_completed(&input) {
                return Err(MaintenanceEdit::Sent);
            }
            if gate.was_written(&input) {
                return Err(MaintenanceEdit::Vanished);
            }
            Ok(gate.disarm(&input.uuid))
        });
        match armed {
            // Disarmed before its final check, so none of it went out.
            Ok(true) => {
                input.set_delivery(DeliveryState::Pending);
                input.attempt = None;
            }
            Ok(false) => {}
            Err(outcome) => return Ok(outcome),
        }
        input.parked = true;
        if !self
            .shared
            .deps
            .idle_queue_replace(chat_id, &input.uuid, &input)?
        {
            return Ok(MaintenanceEdit::Vanished);
        }
        self.show_rewritten_input(chat_id, &input);
        self.shared.show_parked(&input.uuid, true);
        self.notify_queue_changed(chat_id);
        self.shared.schedule_maintenance_drain(chat_id);
        Ok(MaintenanceEdit::Done)
    }

    /// Whether Resume can send from `head`, the delivery of the row it
    /// would send first, with the provider started for it.
    pub(super) async fn resumable(
        &self,
        chat_id: &str,
        head: Option<DeliveryState>,
    ) -> Result<bool, SendError> {
        let Some(delivery) = head else {
            return Ok(true);
        };
        if !delivery.ready_to_dispatch() {
            return Ok(false);
        }
        self.start_for_send(chat_id).await?;
        let (_, session) = self.require_live_session(chat_id)?;
        if !session.ready_for_input() {
            return Err(AdapterError::Unavailable(
                "The provider is not ready to resume the queue.",
            )
            .into());
        }
        Ok(true)
    }

    /// Resume sends what Stops parked, in queue order. Callers hold
    /// `maintenance:`.
    pub(super) fn unpark_queue(
        &self,
        chat_id: &str,
        queue: Vec<QueuedInput>,
    ) -> Result<(), SendError> {
        for mut input in queue.into_iter().filter(|input| input.parked) {
            input.parked = false;
            if self
                .shared
                .deps
                .idle_queue_replace(chat_id, &input.uuid, &input)?
            {
                self.shared.show_parked(&input.uuid, false);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "maintenance_queue_park_tests.rs"]
mod tests;
