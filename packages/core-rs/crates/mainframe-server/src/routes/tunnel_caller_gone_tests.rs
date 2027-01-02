//! A caller connected through the tunnel loses its connection when the tunnel
//! closes, and the daemon then drops that caller's request.

use mainframe_runtime::test_support::poll_until;

use super::*;

const SLOW_TO_STOP: &str = "#!/bin/sh\ntrap 'sleep 0.5; exit' TERM\necho 'Registered tunnel connection'\nwhile :; do sleep 0.05; done\n";

/// Sends a request and leaves before its answer.
async fn leave(request: impl Future<Output = Response>) {
    let wait = Duration::from_millis(100);
    assert!(tokio::time::timeout(wait, request).await.is_err());
}

async fn running_ctx(dir: &std::path::Path) -> Arc<AppCtx> {
    let ctx = ctx_running(dir, SLOW_TO_STOP);
    let named = Some(serde_json::from_str(NAMED).unwrap());
    let started = start_with(&ctx, named, &FakeStore::default()).await;
    assert_eq!(started.status(), StatusCode::OK);
    ctx
}

async fn comes_true(check: impl AsyncFnMut() -> bool) {
    let (limit, step) = (Duration::from_secs(10), Duration::from_millis(20));
    poll_until(limit, step, check).await.expect("it finishes");
}

#[tokio::test]
async fn a_stop_is_saved_and_finished_when_its_caller_is_gone() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = running_ctx(dir.path()).await;
    let store = Arc::new(FakeStore::holding_named_tunnel());

    let (at, kept) = (ctx.clone(), store.clone());
    leave(to_the_end(
        async move { stop_with(&at, None, &*kept).await },
    ))
    .await;

    assert!(!store.stored().enabled, "saved before the tunnel closes");
    comes_true(async || ctx.tunnel_url().is_none()).await;
}

#[tokio::test]
async fn a_changed_address_is_saved_when_its_caller_is_gone() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = running_ctx(dir.path()).await;
    let store = Arc::new(FakeStore::default());

    let (at, kept) = (ctx.clone(), store.clone());
    let other = json!({ "token": "other", "url": "https://other.example.com" });
    leave(to_the_end(async move {
        start_with(&at, Some(other), &*kept).await
    }))
    .await;

    comes_true(async || !store.saved.lock().unwrap().is_empty()).await;
    assert_eq!(
        ctx.tunnel_url().as_deref(),
        Some("https://other.example.com")
    );
    ctx.infra.tunnel_manager.stop_all().await;
}

/// Its saved config can be read only once `opens` says so.
struct SlowStore {
    opens: tokio::sync::Notify,
    kept: FakeStore,
}

impl TunnelConfigStore for SlowStore {
    async fn load(&self) -> Result<StoredTunnel, ConfigError> {
        self.opens.notified().await;
        self.kept.load().await
    }

    async fn save(&self, partial: PartialMainframeConfig) -> Result<(), ConfigError> {
        self.kept.save(partial).await
    }

    async fn disable(&self, clear_credentials: bool) -> Result<(), ConfigError> {
        self.kept.disable(clear_credentials).await
    }
}

#[tokio::test]
async fn a_start_asked_for_before_a_stop_leaves_the_tunnel_off() {
    let other = json!({ "token": "other", "url": "https://other.example.com" });
    for start in [other, json!({ "pairing": true })] {
        let dir = tempfile::tempdir().unwrap();
        let ctx = ctx_running(dir.path(), SLOW_TO_STOP);
        let store = SlowStore {
            opens: Default::default(),
            kept: FakeStore::holding_named_tunnel(),
        };
        let stop = async {
            stop_with(&ctx, None, &store).await;
            store.opens.notify_one();
        };

        let (started, ()) = tokio::join!(start_with(&ctx, Some(start), &store), stop);

        assert_eq!(started.status(), StatusCode::CONFLICT);
        assert!(store.kept.saved.lock().unwrap().is_empty());
        assert_eq!(ctx.infra.tunnel_manager.get_url("daemon"), None);
        assert_eq!(ctx.tunnel_url(), None);
    }
}

#[tokio::test]
async fn a_start_that_finishes_after_a_stop_closes_again() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = running_ctx(dir.path()).await;
    let store = FakeStore::default();
    *ctx.infra.tunnel_switch.stops.lock().await += 1;

    let url = ctx.tunnel_url().unwrap();
    let started = order::keep_open(&ctx, 0, url, pairing::turned_on(), &store).await;

    assert_eq!(started.status(), StatusCode::CONFLICT);
    assert!(store.saved.lock().unwrap().is_empty());
    assert_eq!(ctx.infra.tunnel_manager.get_url("daemon"), None);
}
