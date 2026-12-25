//! What a chat from the owner's other worker keeps, written as the chat is made.

use std::rc::Rc;

use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::moved_state::MovedState;
use mainframe_types::private_fork::imported_message_id;
use rusqlite::Connection;

use super::{ChatsRepository, update_columns};
use crate::DbError;
use crate::tags::TagsRepository;
use crate::turn_bookmarks::{self, Bookmark};

impl ChatsRepository {
    /// Runs in the caller's transaction. The new chat's row already holds its model and mode.
    pub(super) fn keep_state(
        &self,
        tx: &Connection,
        chat_id: &str,
        import_id: &str,
        state: &MovedState,
    ) -> Result<(), DbError> {
        let patch = ChatPatch {
            pinned: Some(state.pinned),
            plan_mode: Some(state.settings.plan_mode),
            tuning: state.settings.tuning(),
            ..Default::default()
        };
        update_columns(tx, chat_id, &patch)?;
        self.add_detected_prs(chat_id, &state.pull_requests)?;
        let registry = TagsRepository::new(Rc::clone(&self.db));
        for tag in &state.tags {
            self.chat_tags
                .add(chat_id, &tag.name, Some(tag.color), &registry)?;
        }
        for bookmark in &state.bookmarks {
            let copied = Bookmark {
                message_id: imported_message_id(import_id, bookmark.row),
                excerpt: bookmark.excerpt.clone(),
                turn_time: bookmark.turn_time,
            };
            turn_bookmarks::insert(tx, chat_id, copied)?;
        }
        Ok(())
    }
}
