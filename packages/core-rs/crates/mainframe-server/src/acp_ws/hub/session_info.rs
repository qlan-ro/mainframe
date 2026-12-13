//! Session-wide changes that reach every connection of the hub: the stored
//! title, and the end of a session's activity everywhere.

use std::sync::Arc;

use mainframe_types::acp::update::{SessionInfoUpdate, SessionUpdate, UpdateSessionNotification};

use super::super::facade_conn::{FacadeConnection, StreamOp};
use super::FacadeHub;

impl FacadeHub {
    /// A stored title reaches every connection holding the session, whichever
    /// connection or writer changed it.
    pub(super) fn handle_title_changed(&self, chat_id: &str, title: String) {
        let note = mainframe_acp::rpc::notification(
            "session/update",
            UpdateSessionNotification {
                session_id: chat_id.to_string(),
                update: SessionUpdate::SessionInfoUpdate(SessionInfoUpdate {
                    title: Some(Some(title)),
                    ..SessionInfoUpdate::default()
                }),
                meta: None,
            },
        );
        match serde_json::to_string(&note) {
            Ok(payload) => self.apply_stream_op(
                chat_id,
                StreamOp::Raw {
                    payload,
                    gate_rpc_id: None,
                },
            ),
            Err(error) => tracing::warn!(%error, chat_id, "could not serialize session title"),
        }
    }

    /// Deactivates the session on every connection. Returns the connections
    /// where it was active.
    pub(crate) fn deactivate_session(&self, chat_id: &str) -> Vec<Arc<FacadeConnection>> {
        let mut deactivated = Vec::new();
        for entry in self.connections.iter() {
            if entry.value().deactivate(chat_id) {
                deactivated.push(Arc::clone(entry.value()));
            }
        }
        deactivated
    }
}
