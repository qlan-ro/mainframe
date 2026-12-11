//! A task result in the chat's queue: the user's retry of a stalled one,
//! and withdrawing one its parent already read through a tool.
use super::maintenance_queue_edit::MaintenanceEdit;
use super::*;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::chat::ChatStatus;
use mainframe_types::orchestration::QueuedTaskResult;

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
                .provider_received_input(chat_id, uuid, &result_markers(&input))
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
        let carries = |input: &QueuedInput| input.task_results.iter().any(|r| r.task_id == task_id);
        let Some(input) = self
            .shared
            .deps
            .idle_queue_list(chat_id)?
            .into_iter()
            .find(|input| carries(input))
        else {
            return Ok(None);
        };
        if input.delivery == DeliveryState::Unconfirmed || !wanted() {
            return Ok(None);
        }
        let Some(rest) = self.without_result(chat_id, &input, task_id) else {
            return Ok(None);
        };
        let deps = &self.shared.deps;
        let Some(at) = deps.idle_queue_withdraw_result(chat_id, &input, task_id, rest.as_ref())?
        else {
            return Ok(None);
        };
        match &rest {
            Some(rest) => self.show_rewritten_input(chat_id, rest),
            None => self.forget_queued_input(chat_id, &input),
        }
        info!(chat_id, task_id, "queued task result withdrawn");
        self.notify_queue_changed(chat_id);
        self.event_handler.emit_display(chat_id);
        self.refresh_agent_lineage(chat_id);
        Ok(Some(at))
    }

    /// What stays of `input` without `task_id`'s result: `Some(None)` when the
    /// whole row goes, `None` when the result cannot be taken out.
    fn without_result(
        &self,
        chat_id: &str,
        input: &QueuedInput,
        task_id: &str,
    ) -> Option<Option<QueuedInput>> {
        if input.task_results.len() <= 1 {
            let released = self.release_queued_write(chat_id, input) == MaintenanceEdit::Done;
            return released.then_some(None);
        }
        let content = QueuedTaskResult::remove(&input.task_results, &input.content, task_id)?;
        let mut rest = input.clone();
        rest.task_results.retain(|r| r.task_id != task_id);
        super::maintenance_queue_edit::edit_input(&mut rest, &content);
        Some(Some(rest))
    }
}

/// How the provider's transcript names the results a row carries.
pub(super) fn result_markers(input: &QueuedInput) -> Vec<String> {
    input
        .result_tasks()
        .iter()
        .map(|result| format!("<mainframe-task-result task=\"{}\"", result.task_id))
        .collect()
}

#[cfg(test)]
#[path = "task_result_retry_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "task_result_settle_tests.rs"]
mod settle_tests;
