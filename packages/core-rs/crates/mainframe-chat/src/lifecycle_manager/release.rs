//! The lifecycle half of the idle display release (`idle_release.rs`).
use super::*;

impl ChatLifecycleManager {
    pub(crate) fn is_viewed(&self, chat_id: &str) -> bool {
        self.shared.is_viewed(chat_id)
    }

    /// Tell the chat surface that the chat's derived display state is gone, so
    /// it drops what it derived for it (the facade hub's revision log).
    pub(crate) fn notify_display_released(&self, chat_id: &str) {
        chat_surface::notify(
            self.chat_surface.get(),
            ChatSurfaceEvent::DisplayReleased {
                chat_id: chat_id.to_string(),
            },
        );
    }
}
