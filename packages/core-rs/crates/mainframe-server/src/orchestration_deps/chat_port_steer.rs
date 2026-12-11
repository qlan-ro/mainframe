//! Task results over the live daemon: queued for the parent's next turn, or
//! steered into its running one (orchestration's `steer_delivery.rs`) with
//! the provider input each goes as, its receipt, and the provider's own
//! transcript when the receipt was lost.

use mainframe_chat::chat_manager::{InputReceipt, SteerHandoff};
use mainframe_orchestration::errors::PortError;
use mainframe_orchestration::ports::{SteerOutcome, SteerReceipt};

use mainframe_types::orchestration::QueuedTaskResult;

use super::DaemonOrchestrationPort;

impl DaemonOrchestrationPort {
    pub(super) async fn queue_result(
        &self,
        chat_id: &str,
        text: &str,
        title: &str,
        results: &[QueuedTaskResult],
    ) -> Result<(), PortError> {
        self.chats
            .enqueue_task_result(chat_id, text, title, results)
            .await
            .map_err(|err| PortError::Internal(err.to_string()))
    }

    pub(super) async fn withdraw_result(
        &self,
        chat_id: &str,
        task_id: &str,
        wanted: &(dyn Fn() -> bool + Send + Sync),
    ) -> Option<String> {
        self.chats
            .withdraw_queued_task_result(chat_id, task_id, wanted)
            .await
            .unwrap_or_else(|error| {
                tracing::warn!(chat_id, task_id, %error, "queued task result not withdrawn");
                None
            })
    }

    pub(super) async fn steer_input(
        &self,
        chat_id: &str,
        text: &str,
        input_id: &str,
    ) -> SteerOutcome {
        match self.chats.steer_task_input(chat_id, text, input_id).await {
            Ok(SteerHandoff::Consumed) => SteerOutcome::Consumed,
            Ok(SteerHandoff::AwaitingReceipt) => SteerOutcome::AwaitingReceipt,
            Err(err) if err.never_delivered() => SteerOutcome::Refused,
            Err(err) => {
                tracing::warn!(chat_id, error = %err, "task result steer unconfirmed");
                SteerOutcome::Unconfirmed
            }
        }
    }

    pub(super) fn input_receipt(&self, chat_id: &str, input_id: &str) -> SteerReceipt {
        match self.chats.steer_receipt(chat_id, input_id) {
            InputReceipt::Consumed => SteerReceipt::Consumed,
            InputReceipt::Pending => SteerReceipt::Pending,
            InputReceipt::Lost => SteerReceipt::Lost,
        }
    }

    /// The transcript holds the input itself, or the result of one of
    /// `task_ids` (a provider that records only the text).
    pub(super) async fn transcript_holds(
        &self,
        chat_id: &str,
        input_id: &str,
        task_ids: &[String],
    ) -> Result<bool, PortError> {
        let markers: Vec<String> = task_ids
            .iter()
            .map(|task_id| format!("<mainframe-task-result task=\"{task_id}\""))
            .collect();
        self.chats
            .provider_received_input(chat_id, input_id, &markers)
            .await
            .map_err(|err| PortError::Internal(err.to_string()))
    }
}
