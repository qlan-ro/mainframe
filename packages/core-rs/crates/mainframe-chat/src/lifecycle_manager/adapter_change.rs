//! A chat moving to another adapter, as the chat surface hears of it.
use super::*;

impl ChatLifecycleManager {
    /// Call once `adapter_id` is stored and in the live cell, so a reader the
    /// surface turns away finds the new adapter.
    pub(crate) fn notify_adapter_changed(&self, chat_id: &str, adapter_id: &str) {
        self.event_handler
            .notify_chat_surface(ChatSurfaceEvent::AdapterChanged {
                chat_id: chat_id.to_string(),
                adapter_id: adapter_id.to_string(),
            });
    }
}
