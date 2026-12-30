//! The project-workspace guard on Mainframe's own prompt queue (D22).
//!
//! A prompt is queued only under an active worker grant and carries that
//! grant's epoch. Before it goes out the grant is asked again: an ended grant
//! or a new epoch cancels it, and no answer keeps it held for a later retry.
//! Running turns, approvals and task results are never touched.
use super::maintenance_queue_quiescence::QueueGate;
use super::queued_message_actions::Removal;
use super::*;
use mainframe_db::idle_compaction_queue::QueuedInput;

const GRANT_RETRY: std::time::Duration = std::time::Duration::from_secs(5);

#[derive(Default)]
pub(crate) struct GrantSlot {
    port: std::sync::OnceLock<Arc<dyn QueueGrantPort>>,
    retrying: DashMap<String, ()>,
}

/// What the grant allows for the queue head.
enum GrantGate {
    Dispatch,
    Cancel,
    Retry,
}

impl ChatShared {
    /// Whether Mainframe holds this adapter's prompts until its turn ends.
    pub(crate) fn holds_turn_queue(&self, adapter_id: &str) -> bool {
        holds_turn_queue(adapter_id)
            || (adapter_id == "mock-cli" && self.queue_grant.port.get().is_some())
    }
}

impl ChatManager {
    /// Guards the prompt queue with the worker's project-workspace grant.
    pub fn with_queue_grant(self, port: Arc<dyn QueueGrantPort>) -> Self {
        if self.shared.queue_grant.port.set(port).is_err() {
            tracing::error!("A workspace grant check is already configured");
        }
        self
    }

    /// The active grant's epoch to tag a new queued prompt with; `None` off a
    /// project workspace, refused there without an active grant.
    pub(super) async fn queue_admission(&self) -> Result<Option<u64>, SendError> {
        let Some(port) = self.shared.queue_grant.port.get() else {
            return Ok(None);
        };
        match port.check().await {
            QueueGrant::Active { epoch } => Ok(Some(epoch)),
            QueueGrant::Ended | QueueGrant::Unavailable => Err(SendError::QueueAccessUnconfirmed),
        }
    }

    /// [`Self::queue_gate`], then the grant: a prompt the provider would take
    /// goes out only under the grant it was queued with.
    pub(super) async fn granted_gate(
        &self,
        chat_id: &str,
        session: &dyn AdapterSession,
        input: &QueuedInput,
    ) -> Result<QueueGate, SendError> {
        let gate = self.queue_gate(chat_id, session, input);
        if !matches!(gate, QueueGate::Release) {
            return Ok(gate);
        }
        Ok(match self.grant_gate(chat_id, input).await {
            GrantGate::Dispatch => QueueGate::Release,
            GrantGate::Cancel => {
                self.cancel_ungranted(chat_id, input)?;
                QueueGate::Cancelled
            }
            GrantGate::Retry => {
                self.retry_grant_later(chat_id);
                QueueGate::Hold
            }
        })
    }

    async fn grant_gate(&self, chat_id: &str, input: &QueuedInput) -> GrantGate {
        let Some(port) = self.shared.queue_grant.port.get() else {
            return GrantGate::Dispatch;
        };
        if input.task_result_title().is_some() {
            return GrantGate::Dispatch;
        }
        if self.shared.queue_grant.retrying.contains_key(chat_id) {
            return GrantGate::Retry;
        }
        match port.check().await {
            QueueGrant::Active { epoch } if input.grant_epoch == Some(epoch) => GrantGate::Dispatch,
            QueueGrant::Active { .. } | QueueGrant::Ended => GrantGate::Cancel,
            QueueGrant::Unavailable => GrantGate::Retry,
        }
    }

    pub(super) fn grant_retry_pending(&self, chat_id: &str) -> bool {
        self.shared.queue_grant.retrying.contains_key(chat_id)
    }

    /// Asks again later; one timer per chat however many drains hit it.
    fn retry_grant_later(&self, chat_id: &str) {
        if self
            .shared
            .queue_grant
            .retrying
            .insert(chat_id.to_owned(), ())
            .is_some()
        {
            return;
        }
        let shared = self.shared.clone();
        let chat_id = chat_id.to_owned();
        tokio::spawn(async move {
            tokio::time::sleep(GRANT_RETRY).await;
            shared.queue_grant.retrying.remove(&chat_id);
            shared.schedule_maintenance_drain(&chat_id);
        });
    }

    /// Drops a prompt whose grant ended or was given again.
    fn cancel_ungranted(&self, chat_id: &str, input: &QueuedInput) -> Result<(), SendError> {
        let outcome = self.dismiss_maintenance_input(chat_id, input, Removal::Removed)?;
        info!(
            chat_id,
            uuid = input.uuid,
            ?outcome,
            "queued prompt cancelled: worker access changed"
        );
        self.notify_queue_changed(chat_id);
        self.event_handler.emit_display(chat_id);
        Ok(())
    }
}

#[cfg(test)]
#[path = "maintenance_queue_grant_tests.rs"]
mod tests;
