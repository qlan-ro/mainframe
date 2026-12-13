//! The connections a chat's frames go to.

use std::sync::Arc;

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
}
