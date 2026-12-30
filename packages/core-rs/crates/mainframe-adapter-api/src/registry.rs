//! [`AdapterRegistry`]: the daemon's adapters plus the `AdapterInfo` snapshot
//! each one advertises, refreshed from the installed CLI once refresh is
//! allowed at boot.

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use dashmap::{DashMap, DashSet};
use mainframe_runtime::sync::SingleFlight;
use mainframe_types::adapter::{AdapterInfo, CatalogSource};
use mainframe_types::events::DaemonEvent;
use mainframe_types::sync::LockExt;
use tokio::task::JoinSet;

use crate::resolve_executable::{ResolvedExecutable, Runner};
use crate::{Adapter, BoxFuture};

mod refresh;

/// How long [`AdapterRegistry::list`] waits for a refresh before answering
/// with the snapshots it already has.
const LIST_REFRESH_CAP: Duration = Duration::from_secs(2);

/// What the registry's refresh needs from the daemon, set once with
/// [`AdapterRegistry::configure_refresh`]. Running `--version` goes through
/// the [`Runner`] supertrait.
pub trait RefreshDeps: Runner {
    fn resolve_executable(&self, adapter_id: String) -> BoxFuture<'_, ResolvedExecutable>;
    /// Emit a daemon event. The impl is a non-blocking channel send, so it
    /// cannot fail, and the snapshot is already updated before this call.
    fn emit_event(&self, event: DaemonEvent);
}

/// Registry of the daemon's adapters plus their materialized `AdapterInfo`
/// snapshots. The registry itself is shared as `Arc<AdapterRegistry>`.
#[derive(Default)]
pub struct AdapterRegistry {
    adapters: DashMap<String, Arc<dyn Adapter>>,
    snapshots: DashMap<String, AdapterInfo>,
    /// Adapter ids as registered. The first installed one is the default provider.
    order: Mutex<Vec<String>>,
    deps: OnceLock<Arc<dyn RefreshDeps>>,
    refresh_allowed: AtomicBool,
    /// When set, only these adapters are refreshed; the rest keep their
    /// static catalogs.
    refresh_ids: OnceLock<HashSet<String>>,
    /// Concurrent refreshes of one adapter share a cancellation-safe claim.
    in_flight: SingleFlight,
    /// Adapters whose live catalog has loaded; they are not refreshed again
    /// until [`AdapterRegistry::force_refresh`].
    succeeded: DashSet<String>,
}

impl AdapterRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn register(&self, adapter: Arc<dyn Adapter>) {
        let id = adapter.id().to_string();
        if self.adapters.insert(id.clone(), adapter).is_none() {
            self.order.lock_recover().push(id);
        }
    }

    pub fn get(&self, id: &str) -> Option<Arc<dyn Adapter>> {
        self.adapters.get(id).map(|e| e.value().clone())
    }

    pub fn get_all(&self) -> Vec<Arc<dyn Adapter>> {
        self.adapters.iter().map(|e| e.value().clone()).collect()
    }

    pub fn kill_all(&self) {
        for a in self.adapters.iter() {
            a.value().kill_all();
        }
    }

    /// Stops every session at once, each with its own grace period, and waits for all of them.
    pub async fn stop_sessions(&self) {
        let mut stops = JoinSet::new();
        for session in self.get_all().iter().flat_map(|a| a.live_sessions()) {
            stops.spawn(async move {
                if let Err(error) = session.kill().await {
                    tracing::warn!(session_id = session.id(), %error, "session did not stop");
                }
            });
        }
        while let Some(result) = stops.join_next().await {
            if let Err(error) = result {
                tracing::warn!(%error, "session stop task failed");
            }
        }
    }

    /// Attach the refresh dependencies. The first call (at boot) wins; later
    /// calls are ignored.
    pub fn configure_refresh(&self, deps: Arc<dyn RefreshDeps>) {
        if self.deps.set(deps).is_err() {
            tracing::debug!("adapter refresh deps already configured; keeping the first");
        }
    }

    pub fn allow_refresh(&self) {
        self.refresh_allowed.store(true, Ordering::SeqCst);
    }

    /// Allow refresh for `ids` only. The first allowlist wins.
    pub fn allow_refresh_for(&self, ids: impl IntoIterator<Item = String>) {
        if self.refresh_ids.set(ids.into_iter().collect()).is_err() {
            tracing::debug!("adapter refresh allowlist already set; keeping the first");
        }
        self.allow_refresh();
    }

    /// Seed every adapter's snapshot from its static catalog. Spawns nothing,
    /// so it is safe to call before the server starts.
    pub fn seed_static_snapshots(&self) {
        for entry in self.adapters.iter() {
            let adapter = entry.value();
            self.snapshots.insert(
                adapter.id().to_string(),
                AdapterInfo {
                    id: adapter.id().to_string(),
                    name: adapter.name().to_string(),
                    description: format!("{} adapter", adapter.name()),
                    installed: false,
                    version: None,
                    models: adapter.catalog(),
                    models_revision: Some(1),
                    catalog_source: Some(CatalogSource::Fallback),
                    capabilities: adapter.capabilities(),
                    fork_unavailable_reason: adapter.fork_unavailable_reason(),
                    executable_source: None,
                },
            );
        }
    }

    pub fn get_snapshots(&self) -> Vec<AdapterInfo> {
        let order = self.order.lock_recover().clone();
        let snapshot = |id: &String| self.snapshots.get(id).map(|e| e.value().clone());
        order.iter().filter_map(snapshot).collect()
    }

    /// The provider a chat gets when neither it nor the settings name one.
    pub fn first_installed(&self) -> Option<String> {
        let mut snapshots = self.get_snapshots().into_iter();
        snapshots.find(|info| info.installed).map(|info| info.id)
    }

    /// The snapshots, after giving a pending refresh up to
    /// [`LIST_REFRESH_CAP`] to land. A refresh cut off here is not lost: the
    /// boot path runs `refresh_all` uncapped, and the next call re-joins it
    /// through the single-flight claim.
    pub async fn list(&self) -> Vec<AdapterInfo> {
        if self.refresh_allowed.load(Ordering::SeqCst)
            && tokio::time::timeout(LIST_REFRESH_CAP, self.refresh_all())
                .await
                .is_err()
        {
            tracing::debug!("adapter refresh still running; listing current snapshots");
        }
        self.get_snapshots()
    }

    /// Refresh every adapter, all at once. Idempotent: an adapter whose live
    /// catalog already loaded is skipped.
    pub async fn refresh_all(&self) {
        let ids: Vec<String> = self.adapters.iter().map(|e| e.key().clone()).collect();
        futures_util::future::join_all(ids.iter().map(async |id| {
            if let Err(err) = self.refresh_adapter(id).await {
                tracing::warn!(adapter_id = id, error = %err, "adapter refresh failed");
            }
        }))
        .await;
    }

    /// Re-probe one adapter past the once-per-lifetime gate, after its CLI
    /// was updated in place or its configured path changed: forget the cached
    /// catalog and the successful refresh, then run a fresh `--version` probe,
    /// capability recompute and live catalog request. A refresh already running
    /// may have probed the old CLI, so this waits for it and then runs its own.
    /// A no-op until refresh is allowed at boot.
    pub async fn force_refresh(&self, adapter_id: &str) -> Result<(), crate::AdapterError> {
        let Some(adapter) = self.get(adapter_id) else {
            return Ok(());
        };
        if !self.refresh_allowed.load(Ordering::SeqCst) {
            return Ok(());
        }
        let _claim = loop {
            match self.in_flight.claim(adapter_id) {
                Ok(claim) => break claim,
                Err(waiter) => waiter.wait().await,
            }
        };
        adapter.invalidate_catalog();
        self.succeeded.remove(adapter_id);
        self.run_refresh(adapter_id).await
    }
}
