//! What a provider switch does with a chat whose fork is still pending.
use super::*;
use mainframe_types::segment::{BorrowConversion, SegmentLayout};

use crate::segments::fork_borrow::{BorrowInput, apply_to_layout, borrow_conversion};
use crate::segments::switch_rules::SwitchError;

impl ChatManager {
    /// Whether `chat` is a fork that never ran. One whose first turn was cut
    /// short keeps its pending fork, but its own transcript already holds that
    /// turn, so the fork is retired and the chat switches like any other.
    pub(super) async fn settle_pending_fork(&self, chat: &Chat) -> Result<bool, SwitchError> {
        if self.shared.deps.get_pending_fork(&chat.id)?.is_none() {
            return Ok(false);
        }
        if !crate::transcript_presence::has_transcript(&self.shared, chat).await {
            return Ok(true);
        }
        self.shared.deps.clear_pending_fork(&chat.id)?;
        Ok(false)
    }

    /// An unsent fork's pinned row as a borrowed view of its parent's source
    /// session, applied to `layout` so planning never resumes it (see
    /// `segments::fork_borrow`). `None` for a chat with no pending fork.
    pub(super) fn unsent_fork_borrow(
        &self,
        chat: &Chat,
        layout: &mut SegmentLayout,
        messages: &[ChatMessage],
    ) -> Option<BorrowConversion> {
        let pending = storage_event!(
            self.shared,
            self.shared.deps.get_pending_fork(&chat.id),
            None
        )?;
        let parent_layout = chat
            .parent_chat_id
            .clone()
            .flatten()
            .and_then(|parent| self.shared.deps.segment_store()?.layout(&parent));
        let conversion = borrow_conversion(&BorrowInput {
            chat,
            layout,
            pending: &pending,
            parent_layout: parent_layout.as_ref(),
            messages,
        })?;
        apply_to_layout(layout, &conversion);
        Some(conversion)
    }
}
