//! Read-only views of the registry: the per-project ownership the teardown
//! path needs, and the live listing behind `GET /api/tunnel/ports`.

use super::{Entry, PortTunnelEntryInfo, PortTunnelRegistry, port_tunnel_label};

impl PortTunnelRegistry {
    /// Every tunnel owned by `project_id`, with the chat that started it. The
    /// caller resolves those chats to paths — this crate has no db.
    pub fn entries_for_project(&self, project_id: &str) -> Vec<(u16, String)> {
        let mut entries: Vec<(u16, String)> = self
            .lock()
            .iter()
            .filter(|(_, entry)| entry.scope().project_id == project_id)
            .map(|(port, entry)| (*port, entry.scope().chat_id.clone()))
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
                }),
                Entry::Ready { url, scheme, .. } => {
                    if self.manager.get_url(&port_tunnel_label(*port)).is_some() {
                        live.push(PortTunnelEntryInfo {
                            port: *port,
                            url: Some(url.clone()),
                            ready: true,
                            scheme: *scheme,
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
}
