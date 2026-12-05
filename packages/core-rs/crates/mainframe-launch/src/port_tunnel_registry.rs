//! Ownership, single-flight and listing for the per-port quick tunnels behind
//! `/api/tunnel/ports/*`.
//!
//! `TunnelManager` keeps no scope metadata, offers no listing, and its `start`
//! kills-and-respawns its label — so the dedupe, the in-flight registry and the
//! ownership map live here.
//!
//! **Invariant: this registry never spawns a process.** Every spawn goes through
//! `TunnelManager::start`, which owns the lifelong stdout/stderr drain; a
//! cloudflared child without that drain SIGPIPE-dies moments after it is ready.
//!
//! **Consumers.** A tunnel is shared by everything showing its port — URL
//! tabs on any number of clients. A start may name a consumer; the tunnel then
//! stays up until its last consumer releases it, so one client closing its tab
//! never takes the preview away from another. A start that names no consumer
//! (a chat chip, an older client) pins the tunnel instead: only an explicit
//! stop ends it, as before consumers existed. `stop` ends the tunnel for every
//! consumer.
//!
//! **Scope per holder.** Every holder keeps the chat it asked from. Removing a
//! worktree releases only the holders whose chat lived there
//! (`release_chats`); a tunnel another worktree still holds stays up.
//!
//! The registry mirrors state it does not own: `TunnelManager`'s exit watcher
//! removes a label and broadcasts `stopped` when cloudflared dies, behind this
//! map's back. Every read of a ready entry is therefore liveness-checked
//! against the manager.

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

use tokio::sync::watch;

use crate::tunnel_error::TunnelStartError;
use crate::tunnel_manager::TunnelManager;
use mainframe_types::events::OriginScheme;

#[cfg(test)]
#[path = "port_tunnel_registry_consumer_tests.rs"]
mod consumer_tests;
#[cfg(test)]
#[path = "port_tunnel_registry_dns_tests.rs"]
mod dns_tests;
#[cfg(test)]
#[path = "port_tunnel_registry_scheme_tests.rs"]
mod scheme_tests;
#[cfg(test)]
#[path = "port_tunnel_registry_scope_tests.rs"]
mod scope_tests;
#[cfg(test)]
#[path = "port_tunnel_registry_tests.rs"]
mod tests;

mod abandon;
mod holders;
mod listing;
mod request;
mod start;
mod teardown;

pub use holders::MAX_PORT_TUNNEL_HOLDERS;
pub use request::{PortTunnelRelease, PortTunnelRequest};

use holders::{Cancel, Holders};

/// Kept in sync with `PORT_TUNNEL_LABEL_PREFIX` in
/// `packages/types/src/smart-actions/port-tunnels.ts`, which the UI uses to
/// filter `tunnel:status` events.
pub const PORT_TUNNEL_LABEL_PREFIX: &str = "port:";

pub fn port_tunnel_label(port: u16) -> String {
    format!("{PORT_TUNNEL_LABEL_PREFIX}{port}")
}

/// The chat scope one holder asked from. The effective path is deliberately
/// *not* captured: `disable_worktree` moves a chat's path afterwards, so
/// teardown resolves the path from `chat_id` instead.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PortTunnelScope {
    pub project_id: String,
    pub chat_id: String,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PortTunnelEntryInfo {
    pub port: u16,
    pub url: Option<String>,
    pub ready: bool,
    pub scheme: OriginScheme,
    /// Whether the tunnel's hostname resolved at its last DNS check. A ready
    /// tunnel whose check timed out reports `Some(false)`; `None` while starting.
    pub dns_verified: Option<bool>,
}

type StartOutcome = Result<String, TunnelStartError>;
type Waiters = watch::Sender<Option<StartOutcome>>;

enum Entry {
    Starting {
        scheme: OriginScheme,
        holders: Holders,
        waiters: Waiters,
        cancel: Option<Cancel>,
    },
    Ready {
        scheme: OriginScheme,
        holders: Holders,
        url: String,
    },
}

impl Entry {
    fn holders(&self) -> &Holders {
        match self {
            Entry::Starting { holders, .. } | Entry::Ready { holders, .. } => holders,
        }
    }

    fn scheme(&self) -> OriginScheme {
        match self {
            Entry::Starting { scheme, .. } | Entry::Ready { scheme, .. } => *scheme,
        }
    }

    fn holders_mut(&mut self) -> &mut Holders {
        match self {
            Entry::Starting { holders, .. } | Entry::Ready { holders, .. } => holders,
        }
    }
}

enum StartAction {
    Existing(String),
    Refused(TunnelStartError),
    Wait(watch::Receiver<Option<StartOutcome>>),
    Spawn(Waiters),
}

pub struct PortTunnelRegistry {
    manager: Arc<TunnelManager>,
    inner: Mutex<HashMap<u16, Entry>>,
}

impl PortTunnelRegistry {
    pub fn new(manager: Arc<TunnelManager>) -> Self {
        Self {
            manager,
            inner: Mutex::new(HashMap::new()),
        }
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<u16, Entry>> {
        self.inner.lock_recover()
    }
}
