use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatShared {
    pub(crate) fn restore_queue_pause(&self, chat_id: &str) -> Result<(), AdapterError> {
        if let dashmap::mapref::entry::Entry::Vacant(entry) =
            self.queue_pauses.entry(chat_id.to_owned())
            && let Some(reason) = self
                .deps
                .idle_queue_pause_reason(chat_id)
                .map_err(|_| AdapterError::Message("Queue pause unavailable".into()))?
        {
            entry.insert(reason);
        }
        Ok(())
    }

    pub(crate) fn pause_maintenance_queue(&self, chat_id: &str, reason: &str) -> bool {
        use dashmap::mapref::entry::Entry;
        // Under the write gate: a final check sees the pause, or ran before it.
        let gate = self.queue_write_gate(chat_id);
        let _gate = gate.lock_recover();
        // A Send now the drain has not used yet ends with the pause, so it
        // cannot carry over into Resume and skip the wait for quiescence.
        self.drop_forced_release(chat_id);
        let persist = || {
            if self
                .deps
                .idle_queue_set_pause(chat_id, Some(reason))
                .is_err()
            {
                tracing::warn!(chat_id, "queue pause persistence failed");
            }
        };
        match self.queue_pauses.entry(chat_id.to_owned()) {
            Entry::Occupied(mut entry) if reason == "Stopped" => {
                entry.insert(reason.to_owned());
                persist();
                true
            }
            Entry::Occupied(_) => false,
            Entry::Vacant(entry) => {
                let _pause = entry.insert(reason.to_owned());
                persist();
                true
            }
        }
    }
}

impl ChatManager {
    /// Resume ends a pause. The head still waits for the provider to be
    /// quiet; only Send now (`send_held_queue_now`) skips that wait.
    pub async fn resume_maintenance_queue(&self, chat_id: &str) -> Result<(), SendError> {
        self.lifecycle.wait_for_interrupt(chat_id).await;
        self.lifecycle.finish_closing_session(chat_id).await?;
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        let _queue_control = self
            .handoff_locks
            .acquire(&format!("queue-control:{chat_id}"))
            .await;
        self.shared.restore_queue_pause(chat_id)?;
        if !self.shared.queue_pauses.contains_key(chat_id) {
            return Ok(());
        }
        let head = self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .into_iter()
            .next();
        if let Some(head) = &head {
            if !head.delivery.ready_to_dispatch() {
                return Ok(());
            }
            if !self.session_is_spawned(chat_id) {
                self.lifecycle.start_chat(chat_id).await;
            }
            let (_, session) = self.require_live_session(chat_id)?;
            if !session.ready_for_input() {
                return Err(AdapterError::Unavailable(
                    "The provider is not ready to resume the queue.",
                )
                .into());
            }
        }
        let dashmap::mapref::entry::Entry::Occupied(pause) =
            self.shared.queue_pauses.entry(chat_id.to_owned())
        else {
            return Ok(());
        };
        self.shared.deps.idle_queue_set_pause(chat_id, None)?;
        pause.remove();
        self.notify_queue_changed(chat_id);
        if head.is_some() {
            self.shared.schedule_maintenance_drain(chat_id);
        }
        Ok(())
    }
}

impl ChatManager {
    /// Send now, offered only on a surfaced hold ("Waiting for background
    /// agents"): sends the clicked row even though the provider may still be
    /// working, so it can enter that work. The row must still be both the
    /// queue head and the row the surfaced hold is about; a click that went
    /// stale (the hold ended, or the head changed) is refused, never applied
    /// to another row.
    pub async fn send_held_queue_now(
        &self,
        chat_id: &str,
        message_id: &str,
    ) -> Result<(), SendError> {
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        let _queue_control = self
            .handoff_locks
            .acquire(&format!("queue-control:{chat_id}"))
            .await;
        // Under the write gate, which a pause also takes: a pause either
        // landed before this check and refuses the click, or comes after the
        // release is armed and clears it.
        #[cfg(test)]
        if let Some(hook) = self.shared.before_send_now_gate.lock_recover().take() {
            hook(&self.shared);
        }
        let gate = self.shared.queue_write_gate(chat_id);
        let gate = gate.lock_recover();
        let head = self.dispatchable_head(chat_id)?.filter(|head| {
            head.message.id == message_id && self.shared.surfaced_hold_for(chat_id, &head.uuid)
        });
        let Some(head) = head else {
            return Err(SendError::SendNowStale);
        };
        self.force_release(chat_id, &head.uuid);
        drop(gate);
        self.notify_queue_changed(chat_id);
        self.shared.schedule_maintenance_drain(chat_id);
        Ok(())
    }
}

#[cfg(test)]
#[path = "maintenance_queue_pause_tests.rs"]
mod tests;
