//! Ending a port tunnel: an explicit stop for every consumer, or one
//! consumer's release that stops it only when nobody else holds it.

use super::holders::Cancel;
use super::{Entry, PortTunnelRegistry, PortTunnelRelease, port_tunnel_label};

impl PortTunnelRegistry {
    /// Stops the tunnel for every consumer. Idempotent. Stopping a tunnel that
    /// is still starting is recorded as a cancellation and applied when the
    /// shared start resolves.
    pub async fn stop(&self, port: u16) {
        let removed = {
            let mut inner = self.lock();
            if let Some(Entry::Starting { cancel, .. }) = inner.get_mut(&port) {
                *cancel = Some(Cancel::Stopped);
                None
            } else {
                inner.remove(&port)
            }
        };
        if removed.is_some() {
            self.manager.stop(&port_tunnel_label(port)).await;
        }
    }

    /// `consumer` stops showing `port`'s tunnel. The tunnel is stopped only when
    /// no consumer and no pin is left; every other holder keeps it.
    pub async fn release(&self, port: u16, consumer: &str) -> PortTunnelRelease {
        {
            let mut inner = self.lock();
            let Some(entry) = inner.get_mut(&port) else {
                return PortTunnelRelease::NotHeld;
            };
            let holders = entry.holders_mut();
            if !holders.consumers.remove(consumer) {
                return PortTunnelRelease::NotHeld;
            }
            if !holders.is_empty() {
                return PortTunnelRelease::Released { stopped: false };
            }
            if let Entry::Starting { cancel, .. } = entry {
                cancel.get_or_insert(Cancel::Released);
                return PortTunnelRelease::Released { stopped: true };
            }
            inner.remove(&port);
        }
        self.manager.stop(&port_tunnel_label(port)).await;
        PortTunnelRelease::Released { stopped: true }
    }
}
