//! Session-wide changes that reach every connection of the hub: the stored
//! title, and the end of a session's activity everywhere.

use std::sync::Arc;

use mainframe_types::acp::update::{SessionInfoUpdate, SessionUpdate, UpdateSessionNotification};

use super::super::facade_conn::FacadeConnection;
use super::FacadeHub;
use super::raw_frame_kind::RawFrameKind;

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
        self.push_notification(chat_id, &note, RawFrameKind::SessionInfo);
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
