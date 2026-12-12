//! An editor session over a running language server.

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use tokio::sync::mpsc;

use crate::manager::{ClientSlot, LspServerHandle, ManagerState};
use crate::protocol;

/// What the socket should send next.
#[derive(Debug, PartialEq, Eq)]
pub enum ClientEvent {
    /// A JSON-RPC message for the editor.
    Message(String),
    /// Close the socket: the server exited, shut down, or another session
    /// replaced this one.
    Close { code: u16, reason: &'static str },
}

static NEXT_CLIENT_ID: AtomicU64 = AtomicU64::new(1);

pub struct LspClient {
    state: Arc<ManagerState>,
    handle: Arc<LspServerHandle>,
    id: u64,
    events: mpsc::UnboundedReceiver<ClientEvent>,
    reattach: bool,
}

impl LspClient {
    pub(crate) fn attach(state: Arc<ManagerState>, handle: Arc<LspServerHandle>) -> Self {
        let id = NEXT_CLIENT_ID.fetch_add(1, Ordering::Relaxed);
        let (events_tx, events) = mpsc::unbounded_channel();
        let reattach = state.attach_client(&handle, ClientSlot::new(id, events_tx));
        Self {
            state,
            handle,
            id,
            events,
            reattach,
        }
    }

    /// Whether the session joined a server another session already started
    /// the handshake with.
    pub fn is_reattach(&self) -> bool {
        self.reattach
    }

    /// The next event for the socket; `None` once the session is detached.
    pub async fn recv(&mut self) -> Option<ClientEvent> {
        self.events.recv().await
    }

    /// Forwards one editor message to the server, waiting for stdin room.
    /// A reattaching session's handshake is answered from the cache.
    pub async fn forward(&mut self, message: String) {
        let kind = protocol::classify_editor(&message);
        match self.handle.reserve().await {
            Ok(permit) => self.handle.admit(self.id, &kind, &message, permit),
            Err(error) => {
                tracing::warn!(
                    %error,
                    language = %self.handle.language(),
                    "LSP message not written to the server"
                );
            }
        }
    }
}

impl Drop for LspClient {
    fn drop(&mut self) {
        self.state.detach_client(&self.handle, self.id);
    }
}

#[cfg(test)]
#[path = "client_tests.rs"]
mod tests;
