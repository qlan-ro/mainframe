//! The single owner of per-chat in-memory teardown.
//!
//! Discard, archive, end and idle offload all drop a chat's live state, but each
//! keeps a different slice of it. Keeping those differences in one table stops
//! the paths from drifting apart: before this module a discarded chat kept its
//! pending worktree offers because only archive and end forgot them.
//!
//! Queued message refs are not cleared here. Killing the session, which every
//! caller does first, runs the sink's exit handler, and that handler clears them.

use mainframe_types::sync::LockExt as _;
use std::sync::{Arc, Mutex};

use crate::chat_manager::Registry;
use crate::event_handler::EventHandler;
use crate::message_cache::MessageCache;
use crate::permission_manager::PermissionManager;
use crate::worktree_offer::WorktreeOfferRegistry;

/// Which teardown is running. Every mode drops the active cell and the display
/// overlays; the rest differs by how much of the chat outlives the call:
///
/// | state            | Discard | Archive | End    | Offload |
/// |------------------|---------|---------|--------|---------|
/// | message cache    | release | release | unpin  | release |
/// | permission state | forget  | clear   | keep   | forget  |
/// | worktree offers  | forget  | forget  | forget | keep    |
/// | worktree setup   | stop    | stop    | stop   | keep    |
/// | release tokens   | forget  | forget  | forget | forget  |
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TeardownMode {
    /// The chat row is deleted (temporary-chat discard, project removal) or
    /// hidden for good (`session/delete`), so nothing about it is worth
    /// keeping, cancelled-prompt tombstones included.
    Discard,
    /// The chat can be unarchived, so permission state is cleared but its
    /// cancelled-prompt tombstones survive to drop a late answer.
    Archive,
    /// An ended chat stays readable: its cached messages are only unpinned so
    /// they become evictable, and its permission state is left as it was.
    End,
    /// The chat is still the user's live chat and reloads on next use, so its
    /// worktree offers survive. Offload runs only when no prompt is pending.
    Offload,
}

pub(crate) struct ChatTeardown {
    pub active_chats: Registry,
    pub messages: Arc<Mutex<MessageCache>>,
    pub permissions: Arc<Mutex<PermissionManager>>,
    pub worktree_offers: Arc<WorktreeOfferRegistry>,
    pub worktree_setups: crate::worktree_setup::WorktreeSetups,
    pub event_handler: Arc<EventHandler>,
}

impl ChatTeardown {
    pub fn clear(&self, chat_id: &str, mode: TeardownMode) {
        self.event_handler.flush_display(chat_id);
        self.active_chats.remove(chat_id);
        {
            let mut messages = self.messages.lock_recover();
            // A chat loaded again starts with no release bookkeeping.
            messages.forget_release_state(chat_id);
            if mode != TeardownMode::End {
                messages.release(chat_id);
            }
        }
        if mode == TeardownMode::End {
            crate::message_cache::unpin(&self.messages, chat_id);
        }
        {
            let mut permissions = self.permissions.lock_recover();
            match mode {
                TeardownMode::Discard | TeardownMode::Offload => permissions.forget(chat_id),
                TeardownMode::Archive => permissions.clear(chat_id),
                TeardownMode::End => {}
            }
        }
        if mode != TeardownMode::Offload {
            self.worktree_offers.forget(chat_id);
            self.worktree_setups.drop_chat(chat_id);
        }
        self.event_handler.clear_display_state(chat_id);
    }
}
