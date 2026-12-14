//! The connections a chat's frames go to, and the chat-wide broadcasts.

use std::sync::Arc;

use tokio::sync::{broadcast, mpsc};

use super::super::facade_conn::FacadeConnection;
use super::FacadeHub;

impl FacadeHub {
    pub fn register(
        &self,
        profile: String,
    ) -> (
        String,
        Arc<FacadeConnection>,
        mpsc::UnboundedReceiver<String>,
    ) {
        let (tx, rx) = mpsc::unbounded_channel();
        let connection = Arc::new(FacadeConnection::new(profile, tx));
        let client_id = nanoid::nanoid!();
        self.connections
            .insert(client_id.clone(), Arc::clone(&connection));
        (client_id, connection, rx)
    }

    pub(crate) fn unregister(&self, client_id: &str) {
        self.connections.remove(client_id);
    }

    pub fn connection_count(&self) -> usize {
        self.connections.len()
    }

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
