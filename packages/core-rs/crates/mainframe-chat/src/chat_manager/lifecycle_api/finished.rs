//! When a session an agent started is over, so it may be archived without asking the person.
use super::archive::{OnlyIf, as_seen};
use super::*;
use mainframe_types::chat::ChatStatus;
use mainframe_types::git::IdleArchiveRequest;
use mainframe_types::seam_error::SeamError;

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

fn is_helper_of(chat: &Chat, parents: &[&str]) -> bool {
    let parent = chat.parent_chat_id.as_ref().and_then(Option::as_ref);
    let asked =
        chat.orchestration.delegation.is_some() || chat.orchestration.asked_by_chat_id.is_some();
    asked
        && chat.status != ChatStatus::Archived
        && parent.is_some_and(|id| parents.contains(&id.as_str()))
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
        let to_come = self.still_to_come(&stored);
        if let Some(why) = to_come.map_err(ArchiveError::Unchecked)? {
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

    fn still_to_come(&self, chat: &Chat) -> Result<Option<&'static str>, SeamError> {
        let limit = chat.stopped_by.as_ref();
        Ok(if chat.orchestration.owes_result {
            Some("Its result hasn’t reached the session that waits for it.")
        } else if self.shared.has_timers(&chat.id) {
            Some("It set itself a timer.")
        } else if limit.is_some_and(|limit| limit.continues_at().is_some()) {
            Some("It goes on when its usage limit resets.")
        } else if self.asked_before_restart(&chat.id)? {
            Some("It waits for the user’s answer.")
        } else if self.helper_is_open(&chat.id)? {
            Some("Something is still open in one of its sub-agents.")
        } else if self.lifecycle.archive_stops_services(chat)? {
            Some("The app it works on still runs.")
        } else {
            None
        })
    }

    /// A request is asked again only once the chat is loaded.
    fn asked_before_restart(&self, chat_id: &str) -> Result<bool, SeamError> {
        Ok(
            self.get_active(chat_id).is_none()
                && !self.shared.deps.asked_calls(chat_id)?.is_empty(),
        )
    }

    /// An archive takes the finished sub-agents along, with their side chats, and leaves one that
    /// still works behind without the session it belongs to.
    fn helper_is_open(&self, chat_id: &str) -> Result<bool, SeamError> {
        let chats = self.shared.deps.chats_list_all()?;
        let finished = self.shared.finished_helpers(chat_id)?;
        let parents: Vec<&str> = finished
            .iter()
            .map(String::as_str)
            .chain([chat_id])
            .collect();
        for helper in chats.iter().filter(|chat| is_helper_of(chat, &parents)) {
            if !finished.contains(&helper.id)
                || helper.side_chat_id.is_some()
                || self.shared.has_timers(&helper.id)
                || self.asked_before_restart(&helper.id)?
                || self.unfinished(helper)?.is_some()
            {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Whether a client shows the chat now.
    pub fn is_on_screen(&self, chat_id: &str) -> bool {
        self.shared.is_viewed(chat_id)
    }
}

#[cfg(test)]
#[path = "finished_tests.rs"]
mod tests;
