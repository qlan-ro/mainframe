//! Every stored title change. A rename always lands; a title Mainframe
//! derives or generates lands only when no rename came after it started.

use super::*;
use crate::chat_manager::RenameError;
use mainframe_types::seam_error::SeamError;

/// Renames per chat in this process. Held across each title write, so a
/// rename and a generated title cannot interleave.
#[derive(Default)]
pub(crate) struct TitleRevisions(Mutex<HashMap<String, u64>>);

/// A rename fails with its write; a generated title still reaches the live
/// chat when its write fails.
enum Write {
    Strict,
    BestEffort,
}

/// The stored form of a title: trimmed, with each run of whitespace one space.
pub fn normalize_title(raw: &str) -> Option<String> {
    let title = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    (!title.is_empty()).then_some(title)
}

impl ChatLifecycleManager {
    /// Taken before a generation reads the current title.
    pub(crate) fn title_revision(&self, chat_id: &str) -> u64 {
        let revisions = self.titles.0.lock_recover();
        revisions.get(chat_id).copied().unwrap_or(0)
    }

    /// A title a user or client chose. Returns the title as stored.
    pub(crate) fn rename(&self, chat_id: &str, raw: &str) -> Result<String, RenameError> {
        let title = normalize_title(raw).ok_or(RenameError::Blank)?;
        let mut revisions = self.titles.0.lock_recover();
        if !self.store_title(chat_id, &title, Write::Strict)? {
            return Err(NotFound::new("Session", chat_id).into());
        }
        *revisions.entry(chat_id.to_string()).or_insert(0) += 1;
        Ok(title)
    }

    /// Stores `title` unless the chat was renamed since `revision`.
    pub(crate) fn store_generated_title(&self, chat_id: &str, title: &str, revision: u64) -> bool {
        let revisions = self.titles.0.lock_recover();
        if revisions.get(chat_id).copied().unwrap_or(0) != revision {
            debug!(chat_id, reason = "renamed", "generated title discarded");
            return false;
        }
        self.store_title(chat_id, title, Write::BestEffort)
            .unwrap_or(false)
    }

    /// Whether the chat still existed to take the title.
    fn store_title(&self, chat_id: &str, title: &str, write: Write) -> Result<bool, SeamError> {
        let cell = self.get_active(chat_id);
        let stored = match &cell {
            Some(cell) => Some(cell.lock_recover().chat.clone()),
            None => self.shared.deps.chats_get(chat_id)?,
        };
        let Some(mut chat) = stored else {
            return Ok(false);
        };
        let patch = ChatPatch {
            title: Some(title.to_string()),
            ..Default::default()
        };
        let update = match write {
            Write::Strict => self.shared.prepare_update(chat_id, &patch)?,
            Write::BestEffort => self.shared.prepare_live_update(chat_id, &patch),
        };
        if let Some(cell) = cell {
            cell.lock_recover().chat.title = Some(title.to_string());
        }
        chat.title = Some(title.to_string());
        update.emit(chat, None);
        chat_surface::notify(
            self.chat_surface.get(),
            ChatSurfaceEvent::TitleChanged {
                chat_id: chat_id.to_string(),
                title: title.to_string(),
            },
        );
        Ok(true)
    }
}
