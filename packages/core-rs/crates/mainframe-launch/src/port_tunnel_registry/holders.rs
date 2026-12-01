//! Who keeps a port tunnel up, for which chat, and why a still-starting one
//! will be stopped.

use std::collections::HashMap;

use super::{PortTunnelRequest, PortTunnelScope};

/// The most holders one tunnel keeps. A client names a consumer per tab, so
/// this is far above real use; it stops a misbehaving client from growing the
/// set without limit.
pub const MAX_PORT_TUNNEL_HOLDERS: usize = 256;

/// Who keeps a tunnel up. Each holder keeps the chat scope it asked from, so
/// tearing down one worktree releases only that worktree's holders.
#[derive(Default)]
pub(super) struct Holders {
    consumers: HashMap<String, PortTunnelScope>,
    /// Starts that named no consumer; only an explicit stop, or the teardown
    /// of their chat's scope, lets go of them.
    pins: Vec<PortTunnelScope>,
}

impl Holders {
    pub(super) fn from_request(scope: PortTunnelScope, request: &PortTunnelRequest) -> Self {
        let mut holders = Self::default();
        holders.add(scope, request);
        holders
    }

    /// Whether `request` would add a holder past the limit.
    pub(super) fn is_full_for(&self, request: &PortTunnelRequest) -> bool {
        let known = match &request.consumer {
            Some(consumer) => self.consumers.contains_key(consumer),
            None => false,
        };
        !known && self.consumers.len() + self.pins.len() >= MAX_PORT_TUNNEL_HOLDERS
    }

    /// Adds `request`'s consumer (or a pin) for `scope`. A consumer that joins
    /// again keeps its latest scope.
    pub(super) fn add(&mut self, scope: PortTunnelScope, request: &PortTunnelRequest) {
        match &request.consumer {
            Some(consumer) => {
                self.consumers.insert(consumer.clone(), scope);
            }
            None if !self.pins.contains(&scope) => self.pins.push(scope),
            None => {}
        }
    }

    pub(super) fn remove_consumer(&mut self, consumer: &str) -> bool {
        self.consumers.remove(consumer).is_some()
    }

    /// Drops every holder whose chat is in `chat_ids`; whether any was dropped.
    pub(super) fn remove_chats(&mut self, chat_ids: &[String]) -> bool {
        let before = self.consumers.len() + self.pins.len();
        self.consumers
            .retain(|_, scope| !chat_ids.contains(&scope.chat_id));
        self.pins.retain(|scope| !chat_ids.contains(&scope.chat_id));
        self.consumers.len() + self.pins.len() != before
    }

    /// The chats in `project_id` that hold this tunnel.
    pub(super) fn chats_in(&self, project_id: &str) -> Vec<String> {
        let mut chats: Vec<String> = self
            .consumers
            .values()
            .chain(&self.pins)
            .filter(|scope| scope.project_id == project_id)
            .map(|scope| scope.chat_id.clone())
            .collect();
        chats.sort_unstable();
        chats.dedup();
        chats
    }

    pub(super) fn is_empty(&self) -> bool {
        self.consumers.is_empty() && self.pins.is_empty()
    }
}

/// Why a still-starting tunnel will be stopped once its start resolves.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Cancel {
    /// Its last holder left; a new holder joining revives it.
    Released,
    /// An explicit stop; nothing revives it.
    Stopped,
}
