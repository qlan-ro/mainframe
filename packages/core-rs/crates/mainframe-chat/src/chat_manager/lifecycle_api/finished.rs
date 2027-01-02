//! When a session an agent started is over, so it may be archived without asking the person.
use super::archive::{OnlyIf, as_seen};
use super::*;
use mainframe_types::git::IdleArchiveRequest;

/// Why only the person may archive `chat`.
fn the_persons(chat: &Chat) -> Option<&'static str> {
    let parent = chat.parent_chat_id.as_ref().and_then(Option::as_ref);
    if chat.temporary || chat.automation_run_id.is_some() || parent.is_some() {
        Some("This is no session of its own.")
    } else if chat.orchestration.created_by_chat_id.is_none() {
        Some("The user started this session, so only they archive it.")
    } else if chat.pinned == Some(true) {
        Some("The user pinned this session.")
    } else if chat.side_chat_id.is_some() {
        // An archive deletes it.
        Some("The user has a side chat in this session.")
    } else {
        None
    }
}

impl ChatManager {
    /// What an archive of this finished session goes by, or why the session stays. Its pull
    /// requests are the caller's to check.
    pub fn finished_session(&self, chat_id: &str) -> Result<IdleArchiveRequest, ArchiveError> {
        let chat = self
            .try_get_chat(chat_id)
            .map_err(ArchiveError::Unchecked)?;
        let chat = chat.ok_or(ArchiveError::Changed)?;
        // Read from the store too, since a report never reaches the live chat.
        let stored = self.shared.deps.chats_get(chat_id);
        let stored = stored.map_err(ArchiveError::Unchecked)?;
        let stored = stored.ok_or(ArchiveError::Changed)?;
        if let Some(why) = the_persons(&stored) {
            return Err(ArchiveError::Kept(why));
        }
        if let Some(work) = self.unfinished(&chat).map_err(ArchiveError::Unchecked)? {
            return Err(ArchiveError::Busy(work));
        }
        if let Some(why) = self.still_to_come(&stored) {
            return Err(ArchiveError::Kept(why));
        }
        as_seen(&chat).ok_or(ArchiveError::Changed)
    }

    /// Archives the chat only while it is still `seen` and finished. Its worktree stays.
    pub async fn archive_finished_session(
        &self,
        chat_id: &str,
        seen: &IdleArchiveRequest,
    ) -> Result<(), ArchiveError> {
        let only_if = OnlyIf {
            seen,
            finished: true,
        };
        self.archive_checked(chat_id, None, Some(only_if)).await?;
        Ok(())
    }

    fn still_to_come(&self, chat: &Chat) -> Option<&'static str> {
        let limit = chat.stopped_by.as_ref();
        if chat.orchestration.owes_result {
            Some("Its result hasn’t reached the session that waits for it.")
        } else if self.shared.has_timers(&chat.id) {
            Some("It set itself a timer.")
        } else if limit.is_some_and(|limit| limit.continues_at().is_some()) {
            Some("It goes on when its usage limit resets.")
        } else {
            None
        }
    }

    /// Whether a client shows the chat now.
    pub fn is_on_screen(&self, chat_id: &str) -> bool {
        self.shared.is_viewed(chat_id)
    }
}

#[cfg(test)]
#[path = "finished_tests.rs"]
mod tests;
