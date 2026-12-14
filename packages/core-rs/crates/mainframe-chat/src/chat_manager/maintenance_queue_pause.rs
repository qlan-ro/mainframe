use super::*;
use dashmap::{DashMap, DashSet};
#[cfg(test)]
use mainframe_types::sync::LockExt as _;

pub(super) struct QueuePauseOutcome {
    pub(super) changed: bool,
    pub(super) save_result: Result<(), SendError>,
}

/// What lets task results past a pause; a fresh pause clears it.
#[derive(Default)]
pub(crate) struct PauseOverrides {
    /// Chats whose pause the user sent a turn past; persisted with the pause.
    pub(super) admits_results: DashSet<String>,
    /// Task results the user retried past the pause, as `(chat, uuid)`.
    released: DashSet<(String, String)>,
    /// Counts each chat's pauses, so a retry begun before one cannot pass it.
    epochs: DashMap<String, u64>,
}

impl ChatShared {
    /// Whether a pause holds the input; `task_result` is a task result's uuid.
    pub(super) fn queue_input_paused(&self, chat_id: &str, task_result: Option<&str>) -> bool {
        self.queue_pauses.get(chat_id).is_some_and(|reason| {
            let admits = self.pause_overrides.admits_results.contains(chat_id);
            self.pause_holds(chat_id, &reason, admits, task_result)
        })
    }

    /// Whether `pause`, known only to the store, holds the task result `uuid`.
    pub(super) fn stored_pause_holds(
        &self,
        chat_id: &str,
        pause: &mainframe_db::idle_compaction_queue::QueuePause,
        uuid: &str,
    ) -> bool {
        self.pause_holds(chat_id, &pause.reason, pause.admits_results, Some(uuid))
    }

    fn pause_holds(
        &self,
        chat_id: &str,
        reason: &str,
        admits_results: bool,
        task_result: Option<&str>,
    ) -> bool {
        let Some(uuid) = task_result else {
            return true;
        };
        reason != "Session ended"
            && !admits_results
            && !self
                .pause_overrides
                .released
                .contains(&(chat_id.to_owned(), uuid.to_owned()))
    }

    pub(super) fn pause_epoch(&self, chat_id: &str) -> u64 {
        self.pause_overrides
            .epochs
            .get(chat_id)
            .map_or(0, |epoch| *epoch)
    }

    pub(super) fn release_task_result(&self, chat_id: &str, uuid: &str) {
        let key = (chat_id.to_owned(), uuid.to_owned());
        self.pause_overrides.released.insert(key);
    }

    /// Ends any override along with the pause it applied to.
    pub(super) fn drop_pause_overrides(&self, chat_id: &str) {
        self.pause_overrides.admits_results.remove(chat_id);
        self.pause_overrides
            .released
            .retain(|(chat, _)| chat != chat_id);
        *self
            .pause_overrides
            .epochs
            .entry(chat_id.to_owned())
            .or_default() += 1;
    }

    pub(crate) fn restore_queue_pause(&self, chat_id: &str) -> Result<(), AdapterError> {
        if self.queue_pauses.contains_key(chat_id) {
            return Ok(());
        }
        if let Some(pause) = self
            .deps
            .idle_queue_pause(chat_id)
            .map_err(|_| AdapterError::Message("Queue pause unavailable".into()))?
        {
            if pause.admits_results {
                self.pause_overrides
                    .admits_results
                    .insert(chat_id.to_owned());
            }
            self.queue_pauses
                .entry(chat_id.to_owned())
                .or_insert(pause.reason);
        }
        Ok(())
    }

    pub(crate) fn pause_maintenance_queue(&self, chat_id: &str, reason: &str) -> bool {
        let outcome = self.persist_queue_pause(chat_id, reason);
        if let Err(error) = outcome.save_result {
            self.emit(DaemonEvent::Error {
                chat_id: Some(chat_id.to_owned()),
                error: error.to_string(),
            });
        }
        outcome.changed
    }

    pub(super) fn persist_queue_pause(&self, chat_id: &str, reason: &str) -> QueuePauseOutcome {
        let changed = self.with_queue_write_gate(chat_id, |_| {
            if reason != "Stopped" && self.queue_pauses.contains_key(chat_id) {
                return false;
            }
            self.drop_forced_release(chat_id);
            self.drop_pause_overrides(chat_id);
            self.queue_pauses
                .insert(chat_id.to_owned(), reason.to_owned());
            true
        });
        let save_result = if changed {
            self.deps
                .idle_queue_set_pause(chat_id, Some(reason))
                .inspect_err(|error| tracing::warn!(chat_id, %error, "queue pause save failed"))
                .map_err(SendError::from)
        } else {
            Ok(())
        };
        QueuePauseOutcome {
            changed,
            save_result,
        }
    }
}

impl ChatManager {
    /// Holds the queue for a Stop; true when the Stop added the pause, which
    /// it then takes back if it fails. Callers hold `queue-control`.
    pub(super) fn pause_for_stop(&self, chat_id: &str) -> Result<bool, SendError> {
        let added = self.shared.restore_queue_pause(chat_id).is_ok()
            && !self.shared.queue_pauses.contains_key(chat_id);
        let outcome = self.shared.persist_queue_pause(chat_id, "Stopped");
        if outcome.changed {
            self.notify_queue_changed(chat_id);
        }
        outcome.save_result?;
        Ok(added)
    }

    /// A failed Stop leaves its turn running, so its pause would only stall
    /// what waits behind that turn. Callers hold `queue-control`.
    pub(super) fn end_failed_stop_pause(&self, chat_id: &str) {
        if let Err(error) = self.shared.deps.idle_queue_set_pause(chat_id, None) {
            tracing::warn!(chat_id, %error, "a failed Stop's queue pause stays");
            return;
        }
        self.shared.with_queue_write_gate(chat_id, |_| {
            self.shared.queue_pauses.remove(chat_id);
            self.shared.drop_pause_overrides(chat_id);
        });
        self.notify_queue_changed(chat_id);
        if !self.shared.queued_for_chat(chat_id).is_empty() {
            self.shared.schedule_maintenance_drain(chat_id);
        }
    }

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
        self.refuse_if_closing(chat_id)?;
        self.shared.restore_queue_pause(chat_id)?;
        if !self.shared.queue_pauses.contains_key(chat_id) {
            return Ok(());
        }
        let head = self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .into_iter()
            .find(|input| self.shared.participates_in_dispatch(chat_id, input));
        if let Some(head) = &head {
            if !head.delivery.ready_to_dispatch() {
                return Ok(());
            }
            self.start_for_send(chat_id).await?;
            let (_, session) = self.require_live_session(chat_id)?;
            if !session.ready_for_input() {
                return Err(AdapterError::Unavailable(
                    "The provider is not ready to resume the queue.",
                )
                .into());
            }
        }
        self.shared.deps.idle_queue_set_pause(chat_id, None)?;
        self.shared.with_queue_write_gate(chat_id, |_| {
            self.shared.queue_pauses.remove(chat_id);
            self.shared.drop_pause_overrides(chat_id);
        });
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
        // The head is read first: the maintenance lock keeps it in place, and
        // the gate is never held over storage.
        let head = self.dispatchable_head(chat_id)?;
        #[cfg(test)]
        if let Some(hook) = self.shared.before_send_now_gate.lock_recover().take() {
            hook(&self.shared);
        }
        // Under the write gate, which a pause also takes: a pause either
        // landed before this check and refuses the click, or comes after the
        // release is armed and clears it.
        let released = self.shared.with_queue_write_gate(chat_id, |_| {
            let head = head.filter(|head| {
                head.message.id == message_id
                    && !self.shared.queue_pauses.contains_key(chat_id)
                    && !self.shared.maintenance.active(chat_id)
                    && self.shared.surfaced_hold_for(chat_id, &head.uuid)
            });
            if let Some(head) = &head {
                self.force_release(chat_id, &head.uuid);
            }
            head.is_some()
        });
        if !released {
            return Err(SendError::SendNowStale);
        }
        self.notify_queue_changed(chat_id);
        self.shared.schedule_maintenance_drain(chat_id);
        Ok(())
    }
}

#[cfg(test)]
#[path = "maintenance_queue_pause_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "task_result_pause_tests.rs"]
pub(in crate::chat_manager) mod task_result_tests;
