//! The connections where a session is active, and the chats whose commands
//! changed.

use std::sync::Arc;

use super::super::facade_conn::FacadeConnection;
use super::FacadeHub;

impl FacadeHub {
    pub(crate) fn active_connections(&self, chat_id: &str) -> Vec<Arc<FacadeConnection>> {
        self.connections
            .iter()
            .filter(|entry| entry.value().is_active(chat_id))
            .map(|entry| Arc::clone(entry.value()))
            .collect()
    }

    pub(crate) fn subscribe_commands_changed(&self) -> tokio::sync::broadcast::Receiver<String> {
        self.commands_changed.subscribe()
    }
}
