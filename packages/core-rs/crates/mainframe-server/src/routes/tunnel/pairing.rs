//! The address a pairing opened. It closes with the pairing, unless a device paired or someone
//! turned the tunnel on meanwhile. A tunnel that already ran is never one of these.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::http::StatusCode;
use axum::response::Response;
use mainframe_runtime::config::PartialMainframeConfig;
use mainframe_types::sync::LockExt;
use serde_json::json;
use tokio::time::Instant;

use super::store::{RuntimeConfigStore, TunnelConfigStore};
use crate::ctx::AppCtx;
use crate::respond::{fail, ok};

/// A minute longer than a code works, so an app that is gone leaves no address behind.
pub(super) const LEASE: Duration = Duration::from_secs(6 * 60);

#[derive(Default)]
pub(crate) struct PairingTunnel {
    claim: Mutex<Option<Claim>>,
    last_id: AtomicU64,
}

struct Claim {
    id: u64,
    renewed: Instant,
    /// The address `/health` told before.
    url_before: Option<String>,
}

impl PairingTunnel {
    pub(super) fn claim(&self, url_before: Option<String>) -> u64 {
        let id = self.last_id.fetch_add(1, Ordering::Relaxed);
        *self.claim.lock_recover() = Some(Claim {
            id,
            renewed: Instant::now(),
            url_before,
        });
        id
    }

    pub(super) fn held(&self) -> bool {
        self.claim.lock_recover().is_some()
    }

    pub(super) fn holds(&self, id: u64) -> bool {
        self.claim
            .lock_recover()
            .as_ref()
            .is_some_and(|c| c.id == id)
    }

    /// A new code extends the address it goes with.
    pub(crate) fn renew(&self) {
        if let Some(claim) = self.claim.lock_recover().as_mut() {
            claim.renewed = Instant::now();
        }
    }

    /// Gives the claim up. The address before it, when there was a claim.
    pub(super) fn release(&self) -> Option<Option<String>> {
        self.claim.lock_recover().take().map(|c| c.url_before)
    }

    fn ends(&self, id: u64, lease: Duration) -> Option<Instant> {
        let claim = self.claim.lock_recover();
        claim
            .as_ref()
            .filter(|c| c.id == id)
            .map(|c| c.renewed + lease)
    }
}

/// Opens an address that closes with the pairing, and saves nothing. A stop waits for `unstopped`
/// and then finds the claim.
pub(super) async fn start(
    ctx: &Arc<AppCtx>,
    options: Option<mainframe_launch::TunnelStartOptions>,
    unstopped: tokio::sync::MutexGuard<'_, u64>,
) -> Response {
    let manager = &ctx.infra.tunnel_manager;
    let claims = &ctx.infra.pairing_tunnel;
    let url_before = ctx.tunnel_url();
    let id = claims.claim(url_before);
    drop(unstopped);
    let started = manager.start(ctx.core.port, "daemon", options).await;
    let held = claims.holds(id);
    match started {
        Ok(url) if held => {
            ctx.infra
                .tunnel_switch
                .decided
                .store(true, Ordering::Relaxed);
            ctx.set_tunnel_url(Some(url.clone()));
            close_when_abandoned(ctx.clone(), id, LEASE);
            ok(json!({ "url": url }))
        }
        Ok(url) => {
            if manager.get_url("daemon").as_deref() == Some(&url) {
                manager.stop("daemon").await;
            }
            fail(StatusCode::CONFLICT, "Pairing was cancelled")
        }
        Err(error) => {
            if held {
                claims.release();
            }
            fail(StatusCode::INTERNAL_SERVER_ERROR, error.to_string())
        }
    }
}

/// Closes the address this pairing opened. Any other tunnel stays as it is.
pub(super) async fn close(ctx: &AppCtx) {
    if let Some(url_before) = ctx.infra.pairing_tunnel.release() {
        ctx.infra.tunnel_manager.stop("daemon").await;
        ctx.set_tunnel_url(url_before);
    }
}

pub(super) fn close_when_abandoned(ctx: Arc<AppCtx>, id: u64, lease: Duration) {
    tokio::spawn(async move {
        while let Some(end) = ctx.infra.pairing_tunnel.ends(id, lease) {
            if end <= Instant::now() {
                tracing::info!("nobody paired; closing the address opened for it");
                return close(&ctx).await;
            }
            tokio::time::sleep_until(end).await;
        }
    });
}

/// A device paired through the address, so it stays, after a restart too.
pub(crate) async fn keep(ctx: &AppCtx) {
    keep_with(ctx, &RuntimeConfigStore).await;
}

pub(super) async fn keep_with(ctx: &AppCtx, store: &impl TunnelConfigStore) {
    if ctx.infra.pairing_tunnel.release().is_none() {
        return;
    }
    if let Err(error) = store.save(turned_on()).await {
        tracing::warn!(%error, "saving the tunnel a device paired through failed");
    }
}

pub(super) fn turned_on() -> PartialMainframeConfig {
    PartialMainframeConfig {
        tunnel: Some(true),
        ..PartialMainframeConfig::default()
    }
}

#[cfg(test)]
#[path = "pairing_tests.rs"]
mod tests;
