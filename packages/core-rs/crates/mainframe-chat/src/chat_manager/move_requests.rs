//! A move the chat's agent suggested waits only until the next message.
use super::*;

impl ChatManager {
    /// Admits a new message under the chat's input lock, which a move also
    /// takes. A message that then fails to send has still overtaken the request.
    pub(super) fn admit_message(&self, chat_id: &str) -> Result<(), SendError> {
        self.refuse_input(chat_id)?;
        self.withdraw_move_request(chat_id)
    }

    /// Refuses input before a restart, to a read-only chat, or to one being archived or removed, before it is queued.
    pub(super) fn refuse_input(&self, chat_id: &str) -> Result<(), SendError> {
        self.refuse_while_restarting()?;
        self.refuse_if_read_only(chat_id)?;
        if !self.lifecycle.is_closing(chat_id) {
            return Ok(());
        }
        let closing = crate::lifecycle_manager::LifecycleError::Closing(chat_id.to_owned());
        Err(AdapterError::DeliveryRejected(closing.to_string()).into())
    }

    pub(super) fn withdraw_move_request(&self, chat_id: &str) -> Result<(), SendError> {
        if self.shared.deps.withdraw_move_request(chat_id)? {
            info!(chat_id, "suggested move withdrawn by a new message");
            self.emit_chat_updated(chat_id);
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "move_requests_tests.rs"]
mod tests;
