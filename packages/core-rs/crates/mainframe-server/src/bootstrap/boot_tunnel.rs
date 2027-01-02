//! Opens the configured tunnel when the daemon starts. The network may come up
//! later than the daemon, so a start that fails is repeated until it succeeds
//! or someone starts or stops the tunnel.

use std::sync::atomic::Ordering;
use std::time::Duration;

use mainframe_launch::{TunnelStartError, TunnelStartOptions};
use mainframe_runtime::config::MainframeConfig;
use tracing::info;

use crate::ctx::AppCtx;

/// The wait before the second try. Each later one is twice as long, up to [`LONGEST_WAIT`].
pub(super) const FIRST_WAIT: Duration = Duration::from_secs(5);
const LONGEST_WAIT: Duration = Duration::from_secs(5 * 60);

pub(crate) async fn open(ctx: &AppCtx, config: &MainframeConfig, first_wait: Duration) {
    if config.tunnel != Some(true) {
        if let Some(url) = config.tunnel_url.clone() {
            ctx.set_tunnel_url(Some(url.clone()));
            info!(tunnel_url = %url, "Using configured tunnel URL (no auto-start)");
        }
        return;
    }
    let options = config.tunnel_token.clone().map(|token| TunnelStartOptions {
        token: Some(token),
        url: config.tunnel_url.clone(),
        ..TunnelStartOptions::default()
    });
    let boot = ctx.infra.tunnel_boot.write().await;
    let mut failed = fails_for_now(ctx, options.clone()).await;
    ctx.infra
        .tunnel_switch
        .waiting
        .store(failed, Ordering::Relaxed);
    drop(boot);
    let mut wait = first_wait;
    while failed {
        tokio::time::sleep(wait).await;
        wait = (wait * 2).min(LONGEST_WAIT);
        // A client's start or stop may be running; the next try sees what came of it.
        let Ok(idle) = ctx.infra.tunnel_boot.try_write() else {
            continue;
        };
        // Clients need not wait for a repeated try, only for the first.
        let _open_to_clients = idle.downgrade();
        if ctx.infra.tunnel_switch.decided.load(Ordering::Relaxed) {
            return;
        }
        failed = fails_for_now(ctx, options.clone()).await;
        ctx.infra
            .tunnel_switch
            .waiting
            .store(failed, Ordering::Relaxed);
    }
}

/// Starts the tunnel. Whether that failed in a way a later try may get past.
async fn fails_for_now(ctx: &AppCtx, options: Option<TunnelStartOptions>) -> bool {
    let manager = &ctx.infra.tunnel_manager;
    match manager.start(ctx.core.port, "daemon", options).await {
        Ok(url) => {
            ctx.set_tunnel_url(Some(url.clone()));
            info!(tunnel_url = %url, "Daemon tunnel started");
            tracing::warn!(
                "Daemon is publicly accessible via tunnel — do not share this URL in untrusted environments"
            );
            false
        }
        Err(error) => {
            tracing::error!(%error, "Failed to start daemon tunnel — continuing without tunnel");
            matches!(
                error,
                TunnelStartError::Timeout { .. } | TunnelStartError::ExitedEarly { .. }
            )
        }
    }
}
