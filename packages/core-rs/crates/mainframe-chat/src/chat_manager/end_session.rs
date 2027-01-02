//! Ends everything a chat has going on while its conversation stays open.
use super::*;
use crate::lifecycle_manager::LifecycleError;

impl ChatManager {
    /// Stops the turn, its tasks and the provider session, and with that the schedules its agent
    /// set. The chat keeps its history, and a later message starts a new session.
    pub async fn end_session(&self, chat_id: &str) -> Result<(), LifecycleError> {
        // A session that ignores the Stop is closed all the same.
        if let Err(error) = self.stop_chat(chat_id).await {
            tracing::warn!(chat_id, %error, "the turn did not stop; closing its session");
        }
        self.kill_background_tasks(chat_id).await;
        self.lifecycle.stop_and_hold_start(chat_id).await?;
        Ok(())
    }
}
