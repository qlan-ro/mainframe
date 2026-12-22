//! Letting go of the pinned tunnels nobody visits. A pin has no client to
//! release it, so without this a chat link's public address stays up for days.

use std::time::Duration;

use super::{Entry, PortTunnelRegistry, PortTunnelRelease, port_tunnel_label};

const IDLE_LIMIT: Duration = Duration::from_secs(30 * 60);
const CHECK_EVERY: Duration = Duration::from_secs(60);

impl PortTunnelRegistry {
    pub async fn run_idle_checks(&self) {
        loop {
            tokio::time::sleep(CHECK_EVERY).await;
            self.release_idle(IDLE_LIMIT).await;
        }
    }

    /// Drops the pins of every tunnel without a visit for `limit`. A tunnel a
    /// consumer still shows stays up, and so does one that cannot be measured.
    pub(super) async fn release_idle(&self, limit: Duration) {
        for port in self.pinned_ports() {
            let Some(usage) = self.manager.usage(&port_tunnel_label(port)).await else {
                continue;
            };
            let released = self
                .release_where(port, |holders| holders.remove_idle_pins(&usage, limit))
                .await;
            if let PortTunnelRelease::Released { stopped } = released {
                tracing::info!(port, stopped, "port tunnel unused; its chat links let go");
            }
        }
    }

    fn pinned_ports(&self) -> Vec<u16> {
        self.lock()
            .iter()
            .filter(|(_, entry)| {
                matches!(entry, Entry::Ready { .. }) && entry.holders().is_pinned()
            })
            .map(|(port, _)| *port)
            .collect()
    }
}
