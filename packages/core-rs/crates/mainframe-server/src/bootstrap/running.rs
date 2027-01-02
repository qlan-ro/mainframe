use std::panic::{AssertUnwindSafe, resume_unwind};

use futures_util::FutureExt as _;

use super::*;

/// The processes a daemon that ends must not leave behind.
pub(super) struct Running {
    adapters: Arc<AdapterRegistry>,
    launches: Arc<LaunchRegistry>,
    tunnels: Arc<TunnelManager>,
}

impl Running {
    pub(super) fn of(ctx: &AppCtx) -> Self {
        Self {
            adapters: ctx.core.adapter_registry.clone(),
            launches: ctx.infra.launch_registry.clone(),
            tunnels: ctx.infra.tunnel_manager.clone(),
        }
    }

    pub(super) fn among(resources: &resources::Resources) -> Self {
        Self {
            adapters: resources.adapters.clone(),
            launches: resources.launch_registry.clone(),
            tunnels: resources.tunnel_manager.clone(),
        }
    }

    pub(super) async fn stop(&self) {
        tokio::join!(
            self.adapters.stop_sessions(),
            shutdown_launches_and_tunnels(&self.launches, &self.tunnels),
        );
    }

    /// Runs the daemon's own `work`. A panic in it ends the daemon, so these stop first.
    pub(super) async fn stopped_by_panic<T>(self, work: impl Future<Output = T>) -> T {
        match AssertUnwindSafe(work).catch_unwind().await {
            Ok(done) => done,
            Err(panic) => {
                self.stop().await;
                resume_unwind(panic)
            }
        }
    }
}
