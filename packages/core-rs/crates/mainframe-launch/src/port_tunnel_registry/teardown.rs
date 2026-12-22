//! Ending a port tunnel: an explicit stop for every holder, or a release of
//! one consumer (or of one scope's holders) that stops it only when nobody
//! else holds it.

use super::holders::{Cancel, Holders};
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
        self.release_where(port, |holders| holders.remove_consumer(consumer))
            .await
    }

    /// Releases every holder of `port` that asked from one of `chat_ids` — a
    /// removed worktree's chats. Holders from any other scope keep the tunnel;
    /// it stops only when none is left.
    pub async fn release_chats(&self, port: u16, chat_ids: &[String]) -> PortTunnelRelease {
        self.release_where(port, |holders| holders.remove_chats(chat_ids))
            .await
    }

    pub(super) async fn release_where(
        &self,
        port: u16,
        remove: impl FnOnce(&mut Holders) -> bool,
    ) -> PortTunnelRelease {
        {
            let mut inner = self.lock();
            let Some(entry) = inner.get_mut(&port) else {
                return PortTunnelRelease::NotHeld;
            };
            let holders = entry.holders_mut();
            if !remove(holders) {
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
