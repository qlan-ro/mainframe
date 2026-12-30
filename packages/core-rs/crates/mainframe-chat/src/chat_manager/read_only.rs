//! A question that must not change anything runs in a process without the tools for it.

use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    fn follows_rule(&self, chat_id: &str, read_only: bool) -> bool {
        let cell = self.get_active(chat_id);
        cell.map_or(!read_only, |cell| {
            cell.lock_recover().read_only == read_only
        })
    }

    /// The queue hands what it holds to the process that is there, so a prompt that needs
    /// another one never waits in it.
    pub(super) fn unheld_by_another_rule<'a>(
        &self,
        chat_id: &str,
        message: NewMessage<'a>,
    ) -> NewMessage<'a> {
        let unheld = message.unheld || !self.follows_rule(chat_id, message.read_only);
        NewMessage { unheld, ..message }
    }

    /// Refuses a prompt that would join work under the other rule.
    pub(super) fn check_read_only(&self, chat_id: &str, wanted: bool) -> Result<(), SendError> {
        if self.follows_rule(chat_id, wanted) {
            return Ok(());
        }
        let cell = self.get_active(chat_id);
        let busy = cell.is_some_and(|cell| is_working(&cell.lock_recover().chat))
            || self.queued_message_count(chat_id) > 0
            || self.shared.has_live_tasks(chat_id);
        if busy {
            return Err(SendError::NotIdle);
        }
        Ok(())
    }

    /// What a process may do is fixed when it starts, so a change needs a new one.
    pub(super) async fn keep_read_only(
        &self,
        chat_id: &str,
        wanted: bool,
    ) -> Result<(), SendError> {
        self.check_read_only(chat_id, wanted)?;
        if wanted {
            self.lifecycle.load_chat(chat_id).await;
        }
        let Some(cell) = self.get_active(chat_id) else {
            return Ok(());
        };
        if self.follows_rule(chat_id, wanted) {
            return Ok(());
        }
        self.lifecycle.try_stop_chat(chat_id).await?;
        cell.lock_recover().read_only = wanted;
        Ok(())
    }
}

#[cfg(test)]
#[path = "read_only_tests.rs"]
mod tests;
