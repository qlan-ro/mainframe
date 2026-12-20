//! Clearing a chat's queue when it is stopped, ended or archived. A task
//! result leaves as `delivered` when its provider may hold it, else `dropped`.
use super::*;
use mainframe_db::idle_compaction_queue::{DeliveryState, QueuedInput};
use mainframe_types::seam_error::SeamError;
use mainframe_types::sync::LockExt as _;
use std::collections::HashSet;

impl ChatManager {
    /// Stop clears the input it `listed`, under `queue-control:`, so it cannot
    /// also wait on the drain's lock, which is taken before that one.
    pub(super) async fn cancel_maintenance_queue(
        &self,
        chat_id: &str,
        listed: &HashSet<String>,
    ) -> Result<(), SeamError> {
        for input in self.disarm_queue(chat_id, Some(listed))? {
            let arrived =
                written_without_receipt(&input) && self.provider_may_hold(chat_id, &input).await;
            self.clear_queued_input(chat_id, &input, arrived)?;
        }
        Ok(())
    }

    /// End and Archive, before the provider closes: under the drain's lock, so
    /// no write is in flight. Clears what is known unsent and returns the
    /// results written without a receipt, for [`Self::settle_closed_queue`].
    pub(super) async fn close_maintenance_queue(
        &self,
        chat_id: &str,
    ) -> Result<Vec<QueuedInput>, SeamError> {
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        let mut written = Vec::new();
        for input in self.disarm_queue(chat_id, None)? {
            if written_without_receipt(&input) {
                written.push(input);
            } else {
                self.clear_queued_input(chat_id, &input, false)?;
            }
        }
        Ok(written)
    }

    /// Once the provider closed: a receipt since took the row, otherwise its
    /// final transcript decides.
    pub(super) async fn settle_closed_queue(&self, chat_id: &str, written: Vec<QueuedInput>) {
        if written.is_empty() {
            return;
        }
        let _lock = self
            .handoff_locks
            .acquire(&format!("maintenance:{chat_id}"))
            .await;
        let queue =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.idle_queue_list(chat_id));
        for input in written {
            if !queue.iter().any(|row| row.uuid == input.uuid) {
                continue;
            }
            let arrived = self.provider_may_hold(chat_id, &input).await;
            storage_event!(self.shared, Some(chat_id); self.clear_queued_input(chat_id, &input, arrived));
        }
    }

    /// Disarmed under the write gate first, so no final check admits a row
    /// meanwhile; the store is updated after the gate is released.
    fn disarm_queue(
        &self,
        chat_id: &str,
        only: Option<&HashSet<String>>,
    ) -> Result<Vec<QueuedInput>, SeamError> {
        let mut inputs = self.shared.deps.idle_queue_list(chat_id)?;
        if let Some(only) = only {
            inputs.retain(|input| only.contains(&input.uuid));
        }
        self.shared.with_queue_write_gate(chat_id, |gate| {
            for input in &inputs {
                gate.disarm(&input.uuid);
            }
        });
        Ok(inputs)
    }

    fn clear_queued_input(
        &self,
        chat_id: &str,
        input: &QueuedInput,
        arrived: bool,
    ) -> Result<(), SeamError> {
        if arrived {
            self.shared.deps.idle_queue_remove(chat_id, &input.uuid)?;
        } else {
            self.shared.deps.idle_queue_discard(chat_id, &input.uuid)?;
        }
        self.shared.queued_contexts.forget(chat_id, &input.uuid);
        self.remove_queued_ref(chat_id, &input.uuid);
        self.shared
            .messages
            .lock_recover()
            .take_prompt(chat_id, &input.message.id);
        Ok(())
    }

    /// An unreadable transcript counts as holding it.
    async fn provider_may_hold(&self, chat_id: &str, input: &QueuedInput) -> bool {
        self.provider_received_input(chat_id, &input.uuid, &input.prepared_text)
            .await
            .unwrap_or_else(|error| {
                tracing::warn!(chat_id, %error, "cancelled task result kept as delivered");
                true
            })
    }
}

fn written_without_receipt(input: &QueuedInput) -> bool {
    input.delivery == DeliveryState::Unconfirmed && input.task_result_title().is_some()
}
