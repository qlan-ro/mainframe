//! Where one message stands, for a client that lost track of it: its device
//! restarted between taking a message back and hearing that it did.

use super::*;
use crate::message_cache::PromptPhase;
use mainframe_types::sync::LockExt as _;

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum QueuedMessageStatus {
    /// Still in the queue. One with a `delivery` may have gone out already.
    Queued { message: Box<QueuedMessageRef> },
    /// In the conversation.
    Delivered,
    /// On its way out: neither queued any more nor in the conversation yet.
    Unknown,
    /// In neither, so nothing will send it.
    NotFound,
}

impl ChatManager {
    /// Fails when the chat's history cannot be read: a message is only
    /// reported gone once the provider's own transcript lacks it too.
    pub async fn queued_message_status(
        &self,
        chat_id: &str,
        message_id: &str,
    ) -> Result<QueuedMessageStatus, SendError> {
        self.try_get_messages(chat_id, true).await?;
        // The queue first: a message that leaves it meanwhile is found below.
        let mut queued = self.get_queued_for_chat(chat_id).into_iter();
        if let Some(message) = queued.find(|row| row.message_id == message_id) {
            let message = Box::new(message);
            return Ok(QueuedMessageStatus::Queued { message });
        }
        let phase = self
            .shared
            .messages
            .lock_recover()
            .prompt_phase(chat_id, message_id);
        match phase {
            Some(PromptPhase::Inserted) => Ok(QueuedMessageStatus::Delivered),
            Some(_) => Ok(QueuedMessageStatus::Unknown),
            None if self.provider_holds(chat_id, message_id).await? => {
                Ok(QueuedMessageStatus::Delivered)
            }
            None => Ok(QueuedMessageStatus::NotFound),
        }
    }

    /// A message the agent read as its process ended is missing from the cache.
    async fn provider_holds(&self, chat_id: &str, message_id: &str) -> Result<bool, SendError> {
        let chat = self.get_chat(chat_id);
        if chat.is_none_or(|chat| chat.vendor_session_id.is_none()) {
            return Ok(false);
        }
        Ok(self
            .provider_received_matching(chat_id, message_id, |_| false)
            .await?)
    }
}
