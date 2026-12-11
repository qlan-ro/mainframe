//! The user's retry of a task result stalled in the chat's queue.
use super::*;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};

impl ChatManager {
    /// `None` if absent, `Some(false)` while undecidable, else settled or released.
    pub async fn retry_queued_task_result(
        &self,
        chat_id: &str,
        uuid: &str,
    ) -> Result<Option<bool>, SendError> {
        let Some(input) = self.queued_task_result(chat_id, uuid)? else {
            return Ok(None);
        };
        if input.delivery == DeliveryState::Unconfirmed {
            let working = self.get_chat(chat_id).is_some_and(|chat| is_working(&chat));
            if working || self.shared.awaiting_queue_echo(chat_id, &input) {
                return Ok(Some(false));
            }
            let markers: Vec<String> = input
                .task_results
                .iter()
                .map(|result| format!("<mainframe-task-result task=\"{}\"", result.task_id))
                .collect();
            if self
                .provider_received_input(chat_id, uuid, &markers)
                .await?
            {
                self.confirm_uncertain_input(chat_id, &input.message.id)
                    .await?;
                self.refresh_agent_lineage(chat_id);
                self.emit_chat_updated(chat_id);
                return Ok(Some(true));
            }
        }
        self.release_queued_task_result(chat_id, &input).await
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

    /// Back to Pending past any pause, unless the row moved on since `read`.
    async fn release_queued_task_result(
        &self,
        chat_id: &str,
        read: &QueuedInput,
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
        if input.delivery != DeliveryState::Pending {
            self.disarm_queue_write(chat_id, &input.uuid);
            input.set_delivery(DeliveryState::Pending);
            self.shared
                .deps
                .idle_queue_replace(chat_id, &read.uuid, &input)?;
        }
        self.shared.release_task_result(chat_id, &input.uuid);
        info!(chat_id, uuid = input.uuid, "queued task result retried");
        self.emit_chat_updated(chat_id);
        self.shared.schedule_maintenance_drain(chat_id);
        Ok(Some(true))
    }
}

#[cfg(test)]
#[path = "task_result_retry_tests.rs"]
mod tests;
