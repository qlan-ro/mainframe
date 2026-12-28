//! What the setup asks of the computer: where a CLI is, programs run, and who
//! hears of a change.

use std::sync::Arc;

use mainframe_adapter_api::AdapterRegistry;
use mainframe_adapter_api::resolve_executable::{ResolverDeps, resolve_adapter_executable};
use mainframe_runtime::ResolvedPath;
use mainframe_types::BoxFuture;
use mainframe_types::events::DaemonEvent;
use mainframe_types::provider_setup::LocalProviderStatus;
use tokio::sync::{Notify, broadcast};

use crate::cli_update::CliUpdateManager;
use crate::cli_update::install::CommandSpec;
use crate::cli_update::run::{OutputSink, RunLimits, RunOutcome, run_streamed};
use crate::db::Db;

pub struct Located {
    pub path: String,
    pub version: Option<String>,
}

pub trait SetupEnv: Send + Sync {
    /// Why this daemon can't set a provider up.
    fn blocked(&self) -> Option<&'static str>;
    /// The provider's working executable.
    fn locate(&self, provider: &'static str) -> BoxFuture<'_, Option<Located>>;
    fn run(
        &self,
        command: CommandSpec,
        limits: RunLimits,
        sink: OutputSink,
        cancel: Arc<Notify>,
    ) -> BoxFuture<'_, RunOutcome>;
    /// Re-read the provider's models and version once it changed.
    fn reload(&self, provider: &'static str) -> BoxFuture<'_, ()>;
    fn emit(&self, status: LocalProviderStatus);
    fn now_ms(&self) -> i64;
}

pub(super) struct DaemonSetupEnv {
    pub(super) db: Db,
    pub(super) registry: Arc<AdapterRegistry>,
    pub(super) resolved_path: ResolvedPath,
    pub(super) broadcast: broadcast::Sender<DaemonEvent>,
    pub(super) cli_updates: Arc<CliUpdateManager>,
    pub(super) personal_worker: bool,
}

impl SetupEnv for DaemonSetupEnv {
    fn blocked(&self) -> Option<&'static str> {
        if !self.personal_worker {
            return Some("Other people work on this computer too, so its owner sets this up.");
        }
        if rustix::process::geteuid().is_root() {
            return Some("Mainframe runs as the administrator here, so it can't install for you.");
        }
        (!cfg!(any(target_os = "macos", target_os = "linux")))
            .then_some("Mainframe can't install this on your system.")
    }

    fn locate(&self, provider: &'static str) -> BoxFuture<'_, Option<Located>> {
        Box::pin(async move {
            let deps = ResolverDeps {
                settings: &self.db,
                run: &self.resolved_path,
                path: &self.resolved_path,
            };
            let found = resolve_adapter_executable(provider, &deps).await;
            found.valid.then_some(Located {
                path: found.path,
                version: found.version,
            })
        })
    }

    fn run(
        &self,
        command: CommandSpec,
        limits: RunLimits,
        sink: OutputSink,
        cancel: Arc<Notify>,
    ) -> BoxFuture<'_, RunOutcome> {
        let path = &self.resolved_path;
        Box::pin(async move { run_streamed(command, path, limits, sink, cancel.notified()).await })
    }

    fn reload(&self, provider: &'static str) -> BoxFuture<'_, ()> {
        Box::pin(async move {
            if let Err(error) = self.registry.force_refresh(provider).await {
                tracing::warn!(%error, provider, "adapter refresh after provider setup failed");
            }
            if let Err(error) = self.cli_updates.check(provider, true).await {
                tracing::warn!(%error, provider, "CLI version check after provider setup failed");
            }
        })
    }

    fn emit(&self, status: LocalProviderStatus) {
        // Fails only when no websocket client is connected.
        /* expected */
        let _ = self
            .broadcast
            .send(DaemonEvent::ProviderSetupUpdated { status });
    }

    fn now_ms(&self) -> i64 {
        mainframe_types::time::now_ms()
    }
}
