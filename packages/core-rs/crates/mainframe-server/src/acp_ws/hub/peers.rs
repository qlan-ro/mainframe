//! The connections a chat's frames go to, and the chat-wide broadcasts.

use std::sync::Arc;

use tokio::sync::broadcast;

use super::super::facade_conn::FacadeConnection;
use super::FacadeHub;

impl FacadeHub {
    pub(crate) fn attached_connections(&self, chat_id: &str) -> Vec<Arc<FacadeConnection>> {
        self.connections
            .iter()
            .filter(|entry| entry.value().is_attached(chat_id))
            .map(|entry| Arc::clone(entry.value()))
            .collect()
    }

    pub(crate) fn active_connections(&self, chat_id: &str) -> Vec<Arc<FacadeConnection>> {
        self.connections
            .iter()
            .filter(|entry| entry.value().is_active(chat_id))
            .map(|entry| Arc::clone(entry.value()))
            .collect()
    }

    pub(crate) fn subscribe_turn_finished(&self) -> broadcast::Receiver<String> {
        self.turn_finished.subscribe()
    }

    pub(crate) fn subscribe_commands_changed(&self) -> broadcast::Receiver<String> {
        self.commands_changed.subscribe()
    }

    pub(super) fn handle_commands_changed(&self, chat_id: String) {
        // No receiver until a facade session has set up.
        /* expected */
        let _ = self.commands_changed.send(chat_id);
    }
}
