//! Who keeps a port tunnel up, and why a still-starting one will be stopped.

use std::collections::HashSet;

use super::PortTunnelRequest;

/// Who keeps a tunnel up.
#[derive(Default)]
pub(super) struct Holders {
    pub(super) consumers: HashSet<String>,
    /// A start named no consumer; only an explicit stop ends the tunnel.
    pub(super) pinned: bool,
}

impl Holders {
    pub(super) fn from_request(request: &PortTunnelRequest) -> Self {
        let mut holders = Self::default();
        holders.add(request);
        holders
    }

    pub(super) fn add(&mut self, request: &PortTunnelRequest) {
        match &request.consumer {
            Some(consumer) => {
                self.consumers.insert(consumer.clone());
            }
            None => self.pinned = true,
        }
    }

    pub(super) fn is_empty(&self) -> bool {
        self.consumers.is_empty() && !self.pinned
    }
}

/// Why a still-starting tunnel will be stopped once its start resolves.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Cancel {
    /// Its last consumer left; a new consumer joining revives it.
    Released,
    /// An explicit stop; nothing revives it.
    Stopped,
}
