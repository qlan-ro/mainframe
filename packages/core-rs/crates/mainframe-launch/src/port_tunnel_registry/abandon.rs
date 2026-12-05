//! Settling a shared start: the guard that frees a port whose spawning caller
//! stopped waiting, and the wait every joining caller does.

use super::{PortTunnelRegistry, StartOutcome, Waiters};
use crate::tunnel_error::TunnelStartError;
use tokio::sync::watch;

/// Ends a spawning `start` whose caller stopped waiting (a dropped HTTP
/// request) before it settled. Without it the port would stay `Starting`
/// forever, and every later start for it would join a start nobody finishes.
/// The cancelled `TunnelManager::start` has already killed its child.
pub(super) struct AbandonGuard<'a> {
    pub(super) registry: &'a PortTunnelRegistry,
    pub(super) port: u16,
    pub(super) waiters: &'a Waiters,
    pub(super) armed: bool,
}

impl Drop for AbandonGuard<'_> {
    fn drop(&mut self) {
        if !self.armed {
            return;
        }
        self.registry.remove_start(self.port, self.waiters);
        self.waiters
            .send_replace(Some(Err(TunnelStartError::Abandoned)));
    }
}

pub(super) async fn await_outcome(
    waiters: &mut watch::Receiver<Option<StartOutcome>>,
) -> StartOutcome {
    loop {
        if let Some(outcome) = waiters.borrow_and_update().clone() {
            return outcome;
        }
        if waiters.changed().await.is_err() {
            return Err(TunnelStartError::Abandoned);
        }
    }
}
