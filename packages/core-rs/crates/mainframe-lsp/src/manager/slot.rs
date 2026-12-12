use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;
use tokio::sync::mpsc;

use crate::client::ClientEvent;

/// The attached editor session, identified so a replaced session's teardown
/// cannot detach its successor.
pub(crate) struct ClientSlot {
    pub(crate) id: u64,
    /// A failed send means the socket already went away; it is ignored.
    events: mpsc::UnboundedSender<ClientEvent>,
    /// Server messages held back while the session replays its handshake
    /// from the cache; `None` once it is live.
    held: Option<Vec<String>>,
    /// Documents the session opened, closed on its behalf when it leaves so
    /// the next session's `didOpen` is not a second one.
    pub(super) open_documents: BTreeSet<String>,
    /// Server requests delivered to the session and not yet answered, by
    /// JSON id, with the fallback answer sent if the session leaves first.
    pub(super) unanswered: BTreeMap<String, String>,
    /// The session's `initialize`, parked while another session's is still
    /// with the server.
    pub(super) deferred_initialize: Option<DeferredInitialize>,
}

pub(super) struct DeferredInitialize {
    pub(super) id: Value,
    pub(super) message: String,
}

impl ClientSlot {
    pub(crate) fn new(id: u64, events: mpsc::UnboundedSender<ClientEvent>) -> Self {
        Self {
            id,
            events,
            held: None,
            open_documents: BTreeSet::new(),
            unanswered: BTreeMap::new(),
            deferred_initialize: None,
        }
    }

    pub(super) fn start_replay(&mut self) {
        self.held = Some(Vec::new());
    }

    pub(super) fn is_replaying(&self) -> bool {
        self.held.is_some()
    }

    /// Ends the replay, delivering what the server sent meanwhile in order.
    pub(super) fn go_live(&mut self) {
        for message in self.held.take().unwrap_or_default() {
            self.send_now(message);
        }
    }

    /// Delivers a server message, holding it while the session replays.
    pub(super) fn deliver(&mut self, message: String) {
        match &mut self.held {
            Some(held) => held.push(message),
            None => self.send_now(message),
        }
    }

    /// Sends past the replay hold: for replies to the session's own requests
    /// and for server requests, which may arrive during initialization.
    pub(super) fn send_now(&self, message: String) {
        let _ = self.events.send(ClientEvent::Message(message)); /* expected */
    }

    pub(crate) fn close(self, code: u16, reason: &'static str) {
        let _ = self.events.send(ClientEvent::Close { code, reason }); /* expected */
    }

    #[cfg(test)]
    pub(super) fn held_len(&self) -> usize {
        self.held.as_ref().map_or(0, Vec::len)
    }
}
