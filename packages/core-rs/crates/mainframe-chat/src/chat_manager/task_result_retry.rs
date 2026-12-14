//! A task result in the chat's queue: the user's retry of a stalled one,
//! and withdrawing one its parent already read through a tool.
use super::queued_message_actions::Removal;
use super::*;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput, ResultAction};
use mainframe_types::chat::ChatStatus;

impl ChatManager {
    /// Retries a stalled result: `held` where the orchestration holds it, else
    /// the chat's queued row. The pause epoch is read before `held` awaits
    /// anything, so a Stop meanwhile keeps the queued row held.
    pub async fn retry_task_result(
        &self,
        chat_id: &str,
        uuid: &str,
        held: impl Future<Output = Option<bool>>,
    ) -> Result<Option<bool>, SendError> {
        let epoch = self.shared.pause_epoch(chat_id);
        if let Some(retried) = held.await {
            return Ok(Some(retried));
        }
        self.retry_queued_task_result(chat_id, uuid, epoch).await
    }

    /// `None` if absent, `Some(false)` while undecidable, else settled or released.
    async fn retry_queued_task_result(
        &self,
        chat_id: &str,
        uuid: &str,
        epoch: u64,
    ) -> Result<Option<bool>, SendError> {
        let Some(input) = self.queued_task_result(chat_id, uuid)? else {
            return Ok(None);
        };
        if self
            .get_chat(chat_id)
            .is_none_or(|chat| chat.status != ChatStatus::Active)
        {
            return Ok(Some(false));
        }
        if input.delivery == DeliveryState::Unconfirmed {
            let working = self.get_chat(chat_id).is_some_and(|chat| is_working(&chat));
            if working || self.shared.awaiting_queue_echo(chat_id, &input) {
                return Ok(Some(false));
            }
            if self
                .provider_received_input(chat_id, &input.uuid, &input.prepared_text)
                .await?
            {
                self.confirm_uncertain_input(chat_id, &input.message.id)
                    .await?;
                self.refresh_agent_lineage(chat_id);
                self.emit_chat_updated(chat_id);
                return Ok(Some(true));
            }
        }
        self.release_queued_task_result(chat_id, &input, epoch)
            .await
    }

    fn queued_task_result(
        &self,
        chat_id: &str,
        uuid: &str,
    ) -> Result<Option<QueuedInput>, SendError> {
        Ok(self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .into_iter()
            .find(|input| input.task_result_uuid() == Some(uuid)))
    }

    /// Back to Pending past the pause it was read under, unless the row
    /// moved on or a newer pause (a Stop) landed since.
    pub(super) async fn release_queued_task_result(
        &self,
        chat_id: &str,
        read: &QueuedInput,
        epoch: u64,
    ) -> Result<Option<bool>, SendError> {
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        let Some(mut input) = self.queued_task_result(chat_id, &read.uuid)? else {
            return Ok(Some(true));
        };
        if input.delivery != read.delivery || input.attempt != read.attempt {
            return Ok(Some(false));
        }
        if input.delivery != DeliveryState::Unconfirmed
            && self
                .shared
                .deps
                .idle_queue_reconcile_result(chat_id, &input, ResultAction::CheckRetry)?
                .is_none()
        {
            return Ok(Some(false));
        }
        self.acquire_result_session(chat_id).await?;
        let queue_control = self
            .handoff_locks
            .acquire(&format!("queue-control:{chat_id}"))
            .await;
        if self.shared.pause_epoch(chat_id) != epoch {
            return Ok(Some(false));
        }
        if input.delivery != DeliveryState::Pending {
            self.disarm_queue_write(chat_id, &input.uuid);
            input.set_delivery(DeliveryState::Pending);
            self.shared
                .deps
                .idle_queue_replace(chat_id, &read.uuid, &input)?;
        }
        self.shared.release_task_result(chat_id, &input.uuid);
        drop(queue_control);
        info!(chat_id, uuid = input.uuid, "queued task result retried");
        self.emit_chat_updated(chat_id);
        self.shared.schedule_maintenance_drain(chat_id);
        Ok(Some(true))
    }

    /// Starts an offloaded parent; a failed start leaves the result as it was.
    async fn acquire_result_session(&self, chat_id: &str) -> Result<(), SendError> {
        if self.shared.maintenance.active(chat_id) {
            return Ok(());
        }
        if !self.session_is_spawned(chat_id) {
            self.lifecycle.start_chat(chat_id).await;
        }
        self.require_live_session(chat_id).map(|_| ())
    }
}

impl ChatManager {
    /// Takes the result of `task_id` out of the unsent row carrying it, so it
    /// is not delivered again; its siblings in a batch stay. Returns when the
    /// task was acknowledged; `None` when no unsent row carries it or the
    /// reader stopped wanting it.
    pub async fn withdraw_queued_task_result(
        &self,
        chat_id: &str,
        task_id: &str,
        wanted: &(dyn Fn() -> bool + Send + Sync),
    ) -> Result<Option<String>, SendError> {
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        for input in self.shared.deps.idle_queue_list(chat_id)? {
            if input.task_result_title().is_none() || input.delivery == DeliveryState::Unconfirmed {
                continue;
            }
            if !input.task_results.is_empty()
                && !input.task_results.iter().any(|r| r.task_id == task_id)
            {
                continue;
            }
            if !wanted() {
                return Ok(None);
            }
            let action = ResultAction::Acknowledge(task_id.to_owned());
            let Some(change) = self
                .shared
                .deps
                .idle_queue_reconcile_result(chat_id, &input, action)?
            else {
                continue;
            };
            self.update_result_view(chat_id, &input, change.remaining.as_ref());
            info!(chat_id, task_id, "queued task result withdrawn");
            return Ok(change.acknowledged_at);
        }
        Ok(None)
    }

    pub(super) fn claim_task_result(
        &self,
        chat_id: &str,
        input: &mut QueuedInput,
    ) -> Result<bool, SendError> {
        let action = ResultAction::Dispatch(nanoid::nanoid!());
        let Some(change) = self
            .shared
            .deps
            .idle_queue_reconcile_result(chat_id, input, action)?
        else {
            return Ok(false);
        };
        if let Some(stalled) = change.stalled {
            use mainframe_types::sync::LockExt as _;
            self.shared
                .messages
                .lock_recover()
                .append(chat_id, stalled.message);
        }
        let Some(row) = change.remaining else {
            self.update_result_view(chat_id, input, None);
            return Ok(false);
        };
        if row.delivery != DeliveryState::Unconfirmed {
            self.update_result_view(chat_id, input, Some(&row));
            return Ok(false);
        }
        if row.content != input.content {
            self.update_result_view(chat_id, input, Some(&row));
        }
        *input = row;
        Ok(true)
    }

    fn update_result_view(&self, chat_id: &str, read: &QueuedInput, rest: Option<&QueuedInput>) {
        match rest {
            Some(row) => self.show_rewritten_input(chat_id, row),
            None => self.forget_queued_input(chat_id, read, Removal::Removed),
        }
        self.notify_queue_changed(chat_id);
        self.event_handler.emit_display(chat_id);
        self.refresh_agent_lineage(chat_id);
    }
}

#[cfg(test)]
#[path = "task_result_retry_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "task_result_settle_tests.rs"]
mod settle_tests;

#[cfg(test)]
#[path = "task_result_replay_tests.rs"]
mod replay_tests;
