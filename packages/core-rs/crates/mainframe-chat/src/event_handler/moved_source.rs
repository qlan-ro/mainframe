//! The last line of defence for a chat that moved to another worker.
use super::*;

impl SessionSinkImpl {
    /// Whether to drop a turn the agent began by itself, such as from a timer,
    /// because the chat moved. Ends the session that began it.
    pub(super) fn refuse_turn_after_move(&self) -> bool {
        // A chat that moved is never reserved, and a reservation has to yield
        // to the turn before anything reads the database.
        if self.shared.maintenance.active(&self.chat_id) {
            return false;
        }
        let Some(cell) = self.shared.active(&self.chat_id) else {
            return false;
        };
        // Only a turn's first event needs the lookup.
        if cell.lock_recover().chat.process_state == Some(Some(ProcessState::Working)) {
            return false;
        }
        match self.shared.deps.session_move(&self.chat_id) {
            Ok(None) => return false,
            Ok(Some(_)) => {}
            Err(error) => {
                warn!(chat_id = self.chat_id, %error, "reading the session's move failed");
                return false;
            }
        }
        let session = cell.lock_recover().session.clone();
        if let Some(session) = session.filter(|session| !session.is_closing()) {
            warn!(
                chat_id = self.chat_id,
                "refused a turn the agent started in a session that moved"
            );
            let chat_id = self.chat_id.clone();
            // The session reports this event itself, so it can't wait for its own end.
            tokio::spawn(async move {
                if let Err(error) =
                    crate::types::kill_expected(&cell, session.as_ref(), false).await
                {
                    warn!(chat_id, %error, "a moved session did not stop");
                }
            });
        }
        true
    }
}
