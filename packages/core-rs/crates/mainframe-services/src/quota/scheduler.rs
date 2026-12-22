//! Pull cadence for the adapters whose quota source asks to be polled.
//!
//! One unconditional warm-up pull on start (the daemon boots with the app, so the
//! first glance reads fresh numbers), then a focus-gated interval: a timer tick
//! only pulls when a client is connected, so a backgrounded app spends no
//! pulls. There is no explicit focus signal, so a connected client stands
//! in for focus.

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use tokio::task::JoinHandle;

/// The "always fresh" cadence (#252): pull about every five minutes.
const PULL_INTERVAL_MS: u64 = 5 * 60 * 1000;

/// Refresh every polled quota. `QuotaManager::refresh` logs a failed pull and
/// keeps the last-known blob, so a failure never halts the cadence.
pub type RefreshFn = Arc<dyn Fn() -> Pin<Box<dyn Future<Output = ()> + Send>> + Send + Sync>;

/// Focus proxy: a connected client stands in for an explicit focus signal.
pub type HasClientsFn = Arc<dyn Fn() -> bool + Send + Sync>;

pub struct QuotaPullSchedulerDeps {
    pub refresh: RefreshFn,
    pub has_clients: HasClientsFn,
    /// Defaults to `PULL_INTERVAL_MS` when `None`.
    pub interval_ms: Option<u64>,
}

pub struct QuotaPullScheduler {
    deps: Arc<QuotaPullSchedulerDeps>,
    handle: Option<JoinHandle<()>>,
}

impl QuotaPullScheduler {
    #[must_use]
    pub fn new(deps: QuotaPullSchedulerDeps) -> Self {
        Self {
            deps: Arc::new(deps),
            handle: None,
        }
    }

    pub fn start(&mut self) {
        if self.handle.is_some() {
            return;
        }
        let deps = Arc::clone(&self.deps);
        self.handle = Some(tokio::spawn(async move { run(deps).await }));
    }

    pub fn stop(&mut self) {
        if let Some(handle) = self.handle.take() {
            handle.abort();
        }
    }
}

impl Drop for QuotaPullScheduler {
    fn drop(&mut self) {
        self.stop();
    }
}

async fn run(deps: Arc<QuotaPullSchedulerDeps>) {
    (deps.refresh)().await;
    let interval_ms = deps.interval_ms.unwrap_or(PULL_INTERVAL_MS);
    let mut ticker = tokio::time::interval(Duration::from_millis(interval_ms));
    ticker.tick().await; // discard the immediate first tick
    loop {
        ticker.tick().await;
        if (deps.has_clients)() {
            (deps.refresh)().await;
        } else {
            tracing::debug!("skipping timer pull — no connected clients");
        }
    }
}

#[cfg(test)]
#[path = "scheduler_tests.rs"]
mod tests;
