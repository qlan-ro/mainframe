//! Read-only views of the registry: the per-project ownership the teardown
//! path needs, and the live listing behind `GET /api/tunnel/ports`.

use crate::tunnel_manager::DnsRecheck;

use super::{Entry, PortTunnelEntryInfo, PortTunnelRegistry, port_tunnel_label};

impl PortTunnelRegistry {
    /// Every tunnel a chat of `project_id` holds, with each holding chat, as
    /// `(port, chat_id)` pairs. The caller resolves those chats to paths — this
    /// crate has no db.
    pub fn entries_for_project(&self, project_id: &str) -> Vec<(u16, String)> {
        let mut entries: Vec<(u16, String)> = self
            .lock()
            .iter()
            .flat_map(|(port, entry)| {
                entry
                    .holders()
                    .chats_in(project_id)
                    .into_iter()
                    .map(move |chat_id| (*port, chat_id))
            })
            .collect();
        entries.sort_unstable();
        entries
    }

    /// Every live tunnel, ordered by port. Ready entries the manager has already
    /// reaped are pruned rather than reported.
    pub fn list(&self) -> Vec<PortTunnelEntryInfo> {
        let mut inner = self.lock();
        let mut live = Vec::new();
        let mut reaped = Vec::new();
        for (port, entry) in inner.iter() {
            match entry {
                Entry::Starting { scheme, .. } => live.push(PortTunnelEntryInfo {
                    port: *port,
                    url: None,
                    ready: false,
                    scheme: *scheme,
                    dns_verified: None,
                }),
                Entry::Ready { url, scheme, .. } => {
                    let label = port_tunnel_label(*port);
                    if self.manager.get_url(&label).is_some() {
                        live.push(PortTunnelEntryInfo {
                            port: *port,
                            url: Some(url.clone()),
                            ready: true,
                            scheme: *scheme,
                            dns_verified: self.manager.dns_verified(&label),
                        });
                    } else {
                        reaped.push(*port);
                    }
                }
            }
        }
        for port in reaped {
            inner.remove(&port);
        }
        live.sort_unstable_by_key(|entry| entry.port);
        live
    }

    /// Re-check a ready port tunnel's DNS after a timed-out check. `None` when
    /// the port has no established tunnel.
    pub async fn recheck_dns(&self, port: u16) -> Option<DnsRecheck> {
        self.manager.recheck_dns(&port_tunnel_label(port)).await
    }
}
