//! Starting a port tunnel, or joining the one already running or starting:
//! the single-flight plan and the settling of a shared start.

use tokio::sync::watch;

use super::abandon::{AbandonGuard, await_outcome};
use super::holders::Holders;
use super::{
    Entry, PortTunnelRegistry, PortTunnelRequest, PortTunnelScope, StartAction, StartOutcome,
    Waiters, port_tunnel_label,
};
use crate::tunnel_error::TunnelStartError;
use crate::tunnel_manager::TunnelStartOptions;

impl PortTunnelRegistry {
    /// Starts a pinned tunnel for `port` (no consumer), or joins the one
    /// already running or starting.
    pub async fn start(&self, port: u16, scope: PortTunnelScope) -> StartOutcome {
        self.start_with(port, scope, PortTunnelRequest::default())
            .await
    }

    /// Starts a tunnel for `port`, or joins the one already running or starting,
    /// adding `request`'s consumer (or pin) to its holders under `scope`.
    /// Exactly one `TunnelManager::start` is in flight per port at a time.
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
                let outcome = loop {
                    let started = self
                        .manager
                        .start(port, &label, Some(options.clone()))
                        .await;
                    if let Some(outcome) = self.settle(port, &label, started).await {
                        break outcome;
                    }
                };
                abandon.armed = false;
                waiters.send_replace(Some(outcome.clone()));
                outcome
            }
        }
    }

    /// Drop the `Starting` entry `waiters` belongs to, if it is still there.
    pub(super) fn remove_start(&self, port: u16, waiters: &Waiters) {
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
            && self.is_live(label, entry)
        {
            if entry.scheme() != request.scheme {
                return StartAction::Refused(TunnelStartError::SchemeMismatch {
                    port,
                    running: entry.scheme(),
                    requested: request.scheme,
                });
            }
            if entry.holders().is_full_for(request) {
                return StartAction::Refused(TunnelStartError::TooManyHolders { port });
            }
        }
        match inner.get_mut(&port) {
            Some(Entry::Starting {
                waiters,
                holders,
                cancel,
                ..
            }) => {
                holders.add(scope, request);
                // A start its last holder abandoned is wanted again.
                if *cancel == Some(super::Cancel::Released) {
                    *cancel = None;
                }
                return StartAction::Wait(waiters.subscribe());
            }
            Some(Entry::Ready { holders, url, .. }) if self.manager.get_url(label).is_some() => {
                // Joining adds a holder under its own scope; the tunnel keeps
                // its URL and every other holder.
                holders.add(scope, request);
                return StartAction::Existing(url.clone());
            }
            _ => {}
        }
        let (waiters, _) = watch::channel(None);
        inner.insert(
            port,
            Entry::Starting {
                scheme: request.scheme,
                holders: Holders::from_request(scope, request),
                waiters: waiters.clone(),
                cancel: None,
            },
        );
        StartAction::Spawn(waiters)
    }

    /// A starting entry is live; a ready one only while the manager still holds
    /// its tunnel (its exit watcher may have reaped it behind this map's back).
    pub(super) fn is_live(&self, label: &str, entry: &Entry) -> bool {
        match entry {
            Entry::Starting { .. } => true,
            Entry::Ready { .. } => self.manager.get_url(label).is_some(),
        }
    }

    /// The shared start's outcome, or `None` when it must run again: a holder
    /// joined while the tunnel its last holder had left was being stopped.
    async fn settle(&self, port: u16, label: &str, result: StartOutcome) -> Option<StartOutcome> {
        {
            let mut inner = self.lock();
            let url = match result {
                Ok(url) => url,
                Err(err) => {
                    inner.remove(&port);
                    return Some(Err(err));
                }
            };
            let Some(Entry::Starting { cancel, .. }) = inner.get(&port) else {
                return Some(Ok(url));
            };
            if cancel.is_none() {
                if let Some(Entry::Starting {
                    scheme, holders, ..
                }) = inner.remove(&port)
                {
                    inner.insert(
                        port,
                        Entry::Ready {
                            scheme,
                            holders,
                            url: url.clone(),
                        },
                    );
                }
                return Some(Ok(url));
            }
        }
        self.manager.stop(label).await;
        let mut inner = self.lock();
        if let Some(Entry::Starting { cancel: None, .. }) = inner.get(&port) {
            return None;
        }
        inner.remove(&port);
        Some(Err(TunnelStartError::Cancelled))
    }
}
