//! Letting go of the tunnels nobody visits. A pin has no client to release it,
//! and a tab's app can quit without releasing its hold, so without this a
//! public address stays up for days.

use std::time::{Duration, Instant};

use super::{Entry, PortTunnelRegistry, PortTunnelRelease, port_tunnel_label};

const IDLE_LIMIT: Duration = Duration::from_secs(30 * 60);
const CHECK_EVERY: Duration = Duration::from_secs(60);

impl PortTunnelRegistry {
    /// `has_clients` says whether any app is connected now.
    pub async fn run_idle_checks(&self, has_clients: impl Fn() -> bool) {
        let mut last_client = Instant::now();
        loop {
            tokio::time::sleep(CHECK_EVERY).await;
            if has_clients() {
                last_client = Instant::now();
            }
            let apps_gone = last_client.elapsed() >= IDLE_LIMIT;
            self.release_idle(IDLE_LIMIT, apps_gone).await;
        }
    }

    /// Drops the pins of every tunnel without a visit for `limit`, and the
    /// holds of tabs too once `apps_gone`: every app has been away that long.
    /// A tunnel that cannot be measured stays up.
    pub(super) async fn release_idle(&self, limit: Duration, apps_gone: bool) {
        for port in self.measured_ports(apps_gone) {
            let Some(usage) = self.manager.usage(&port_tunnel_label(port)).await else {
                continue;
            };
            let released = self
                .release_where(port, |holders| {
                    holders.remove_idle(&usage, limit, apps_gone)
                })
                .await;
            if let PortTunnelRelease::Released { stopped } = released {
                tracing::info!(port, stopped, "port tunnel unused; its holders let go");
            }
        }
    }

    fn measured_ports(&self, apps_gone: bool) -> Vec<u16> {
        self.lock()
            .iter()
            .filter(|(_, entry)| {
                matches!(entry, Entry::Ready { .. }) && (apps_gone || entry.holders().is_pinned())
            })
            .map(|(port, _)| *port)
            .collect()
    }
}
