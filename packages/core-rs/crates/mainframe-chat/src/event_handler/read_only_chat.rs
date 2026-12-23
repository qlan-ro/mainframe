//! The last line of defence for a chat that takes no input: one that moved to
//! another worker or is on its way to another member, or a removed bot's.
use super::*;

impl SessionSinkImpl {
    /// Whether to drop a turn the agent began by itself, such as from a timer,
    /// because the chat is read-only. Ends the session that began it.
    pub(super) fn refuse_turn_when_read_only(&self) -> bool {
        // A read-only chat is never reserved, and a reservation has to yield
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
        match self.shared.deps.read_only(&self.chat_id) {
            Ok(None) => return false,
            Ok(Some(_)) => {}
            Err(error) => {
                warn!(chat_id = self.chat_id, %error, "reading whether the chat is read-only failed");
                return false;
            }
        }
        let session = cell.lock_recover().session.clone();
        if let Some(session) = session.filter(|session| !session.is_closing()) {
            warn!(
                chat_id = self.chat_id,
                "refused a turn the agent started in a read-only chat"
            );
            let chat_id = self.chat_id.clone();
            // The session reports this event itself, so it can't wait for its own end.
            tokio::spawn(async move {
                if let Err(error) =
                    crate::types::kill_expected(&cell, session.as_ref(), false).await
                {
                    warn!(chat_id, %error, "a read-only chat's session did not stop");
                }
            });
        }
        true
    }
}
