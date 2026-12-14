//! Session-wide changes that reach every connection of the hub: the stored
//! title, the end of a session's activity everywhere, and its move to another
//! adapter's profile.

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

    /// Each connection of another profile loses the session as a detach would
    /// drop it, with its open gates withdrawn. Its next request for the
    /// session gets `-32002`, ACP's answer for a session not active there.
    pub(super) fn handle_adapter_changed(&self, chat_id: &str, adapter_id: &str) {
        for entry in self.connections.iter() {
            let connection = entry.value();
            if connection.profile != adapter_id {
                connection.forget_chat(chat_id);
            }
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
