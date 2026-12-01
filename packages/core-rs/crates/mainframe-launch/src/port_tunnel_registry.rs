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
//! The registry mirrors state it does not own: `TunnelManager`'s exit watcher
//! removes a label and broadcasts `stopped` when cloudflared dies, behind this
//! map's back. Every read of a ready entry is therefore liveness-checked
//! against the manager.

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard};

use tokio::sync::watch;

use crate::tunnel_error::TunnelStartError;
use crate::tunnel_manager::{TunnelManager, TunnelStartOptions};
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
#[path = "port_tunnel_registry_tests.rs"]
mod tests;

mod abandon;
mod holders;
mod listing;
mod request;
mod teardown;

pub use request::{PortTunnelRelease, PortTunnelRequest};

use abandon::{AbandonGuard, await_outcome};

use holders::{Cancel, Holders};

/// Kept in sync with `PORT_TUNNEL_LABEL_PREFIX` in
/// `packages/types/src/smart-actions/port-tunnels.ts`, which the UI uses to
/// filter `tunnel:status` events.
pub const PORT_TUNNEL_LABEL_PREFIX: &str = "port:";

pub fn port_tunnel_label(port: u16) -> String {
    format!("{PORT_TUNNEL_LABEL_PREFIX}{port}")
}

/// The chat scope a tunnel was started for. The effective path is deliberately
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
        scope: PortTunnelScope,
        scheme: OriginScheme,
        holders: Holders,
        waiters: Waiters,
        cancel: Option<Cancel>,
    },
    Ready {
        scope: PortTunnelScope,
        scheme: OriginScheme,
        holders: Holders,
        url: String,
    },
}

impl Entry {
    fn scope(&self) -> &PortTunnelScope {
        match self {
            Entry::Starting { scope, .. } | Entry::Ready { scope, .. } => scope,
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

    /// Starts a pinned tunnel for `port` (no consumer), or joins the one
    /// already running or starting.
    pub async fn start(&self, port: u16, scope: PortTunnelScope) -> StartOutcome {
        self.start_with(port, scope, PortTunnelRequest::default())
            .await
    }

    /// Starts a tunnel for `port`, or joins the one already running or starting,
    /// adding `request`'s consumer (or pin) to its holders. Exactly one
    /// `TunnelManager::start` is in flight per port at a time.
    pub async fn start_with(
        &self,
        port: u16,
        scope: PortTunnelScope,
        request: PortTunnelRequest,
    ) -> StartOutcome {
        let label = port_tunnel_label(port);
        match self.plan_start(port, &label, scope, &request) {
            StartAction::Existing(url) => Ok(url),
            StartAction::Refused(error) => Err(error),
            StartAction::Wait(mut waiters) => await_outcome(&mut waiters).await,
            StartAction::Spawn(waiters) => {
                let mut abandon = AbandonGuard {
                    registry: self,
                    port,
                    waiters: &waiters,
                    armed: true,
                };
                let options = TunnelStartOptions {
                    origin: request.scheme,
                    ..TunnelStartOptions::default()
                };
                let started = self.manager.start(port, &label, Some(options)).await;
                let outcome = self.settle(port, &label, started).await;
                abandon.armed = false;
                waiters.send_replace(Some(outcome.clone()));
                outcome
            }
        }
    }

    /// Drop the `Starting` entry `waiters` belongs to, if it is still there.
    fn remove_start(&self, port: u16, waiters: &Waiters) {
        let mut inner = self.lock();
        if let Some(Entry::Starting { waiters: entry, .. }) = inner.get(&port)
            && entry.same_channel(waiters)
        {
            inner.remove(&port);
        }
    }

    fn plan_start(
        &self,
        port: u16,
        label: &str,
        scope: PortTunnelScope,
        request: &PortTunnelRequest,
    ) -> StartAction {
        let mut inner = self.lock();
        if let Some(entry) = inner.get(&port)
            && entry.scheme() != request.scheme
            && self.is_live(label, entry)
        {
            return StartAction::Refused(TunnelStartError::SchemeMismatch {
                port,
                running: entry.scheme(),
                requested: request.scheme,
            });
        }
        match inner.get_mut(&port) {
            Some(Entry::Starting {
                waiters,
                holders,
                cancel,
                ..
            }) => {
                holders.add(request);
                // A start its last consumer abandoned is wanted again.
                if *cancel == Some(Cancel::Released) {
                    *cancel = None;
                }
                return StartAction::Wait(waiters.subscribe());
            }
            Some(Entry::Ready {
                scope: owner,
                holders,
                url,
                ..
            }) if self.manager.get_url(label).is_some() => {
                // Last-start-wins: a later chat takes ownership of the tunnel it
                // just asked for, without minting a new URL.
                *owner = scope;
                holders.add(request);
                return StartAction::Existing(url.clone());
            }
            _ => {}
        }
        let (waiters, _) = watch::channel(None);
        inner.insert(
            port,
            Entry::Starting {
                scope,
                scheme: request.scheme,
                holders: Holders::from_request(request),
                waiters: waiters.clone(),
                cancel: None,
            },
        );
        StartAction::Spawn(waiters)
    }

    /// A starting entry is live; a ready one only while the manager still holds
    /// its tunnel (its exit watcher may have reaped it behind this map's back).
    fn is_live(&self, label: &str, entry: &Entry) -> bool {
        match entry {
            Entry::Starting { .. } => true,
            Entry::Ready { .. } => self.manager.get_url(label).is_some(),
        }
    }

    async fn settle(&self, port: u16, label: &str, result: StartOutcome) -> StartOutcome {
        {
            let mut inner = self.lock();
            let url = match result {
                Ok(url) => url,
                Err(err) => {
                    inner.remove(&port);
                    return Err(err);
                }
            };
            let Some(Entry::Starting { cancel, .. }) = inner.get(&port) else {
                return Ok(url);
            };
            if cancel.is_none() {
                if let Some(Entry::Starting {
                    scope,
                    scheme,
                    holders,
                    ..
                }) = inner.remove(&port)
                {
                    inner.insert(
                        port,
                        Entry::Ready {
                            scope,
                            scheme,
                            holders,
                            url: url.clone(),
                        },
                    );
                }
                return Ok(url);
            }
        }
        self.manager.stop(label).await;
        self.lock().remove(&port);
        Err(TunnelStartError::Cancelled)
    }
}
