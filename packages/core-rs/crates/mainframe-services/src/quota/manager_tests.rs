use super::*;
use mainframe_types::adapter::{ProviderQuotaStatus, QuotaWindow, QuotaWindowKind};
use mainframe_types::settings_kv::MemorySettings;
use std::sync::Mutex as StdMutex;

const NOW: i64 = 1_700_000_000_000;

fn window(kind: QuotaWindowKind, used_percent: f64, resets_in_ms: i64) -> QuotaWindow {
    QuotaWindow {
        kind,
        used_percent,
        resets_at: Some(NOW + resets_in_ms),
        observed_at: Some(NOW),
        label: None,
    }
}

fn session(used_percent: f64) -> QuotaWindow {
    window(QuotaWindowKind::Session, used_percent, 3 * 60 * 60 * 1000)
}

fn weekly(used_percent: f64) -> QuotaWindow {
    window(
        QuotaWindowKind::Weekly,
        used_percent,
        3 * 24 * 60 * 60 * 1000,
    )
}

fn quota(session: Option<f64>, weekly: Option<f64>, identity: Option<&str>) -> ProviderQuota {
    ProviderQuota {
        status: ProviderQuotaStatus::Ok,
        observed_at: NOW,
        model_windows: vec![],
        session: session.map(self::session),
        weekly: weekly.map(self::weekly),
        account_identity: identity.map(str::to_string),
    }
}

struct Ctx {
    manager: QuotaManager,
    events: Arc<StdMutex<Vec<DaemonEvent>>>,
    settings: Arc<MemorySettings>,
}

impl Ctx {
    fn new(settings: MemorySettings) -> Self {
        let settings = Arc::new(settings);
        let events = Arc::new(StdMutex::new(Vec::new()));
        let events_for_emit = Arc::clone(&events);
        let manager = QuotaManager::new(QuotaManagerDeps {
            settings: settings.clone(),
            emit_event: Box::new(move |e| events_for_emit.lock().unwrap().push(e)),
            now: Some(Box::new(|| NOW)),
        });
        Self {
            manager,
            events,
            settings,
        }
    }

    async fn persisted(&self, key: &str) -> bool {
        self.manager.flush_persistence().await;
        self.settings.get("quota", key).await.unwrap().is_some()
    }

    fn windows(&self, adapter_id: &str) -> (Option<f64>, Option<f64>) {
        let got = self.manager.get(adapter_id).unwrap();
        (
            got.session.map(|w| w.used_percent),
            got.weekly.map(|w| w.used_percent),
        )
    }
}

/// Ingest keys every blob by account: a pull persists under `adapter:identity`
/// and emits; a push with a transient identity sparse-merges into the last
/// known account; a different account lands on a fresh, empty key.
#[tokio::test]
async fn ingest_keys_blobs_by_account_and_merges_pushes_sparsely() {
    let ctx = Ctx::new(MemorySettings::default());
    let result = ctx.manager.ingest(
        "claude",
        quota(Some(40.0), Some(10.0), Some("uuid-1")),
        IngestMode::Pull,
    );
    assert_eq!(result.status, ProviderQuotaStatus::Ok);
    assert!(ctx.persisted("claude:uuid-1").await);
    match ctx.events.lock().unwrap().as_slice() {
        [DaemonEvent::ProviderQuotaUpdated { adapter_id, quota }] => {
            assert_eq!(adapter_id, "claude");
            assert_eq!(quota.session.as_ref().unwrap().used_percent, 40.0);
        }
        other => panic!("expected one quota event, got {other:?}"),
    }

    let transient = Some("transient:identity-read-failed");
    ctx.manager.ingest(
        "claude",
        quota(Some(80.0), None, transient),
        IngestMode::Push,
    );
    assert_eq!(
        ctx.windows("claude"),
        (Some(80.0), Some(10.0)),
        "push keeps prior weekly"
    );
    assert!(!ctx.persisted("claude:transient:identity-read-failed").await);

    ctx.manager.ingest(
        "claude",
        quota(Some(5.0), None, Some("uuid-2")),
        IngestMode::Pull,
    );
    assert_eq!(
        ctx.windows("claude"),
        (Some(5.0), None),
        "swap inherits nothing"
    );
    assert!(ctx.persisted("claude:uuid-2").await);
}

/// An identity-less push with no cached identity lands in the keyless bucket and
/// warms the cache, so the next push keys to the resolved account.
#[tokio::test]
async fn push_warms_the_identity_cache_so_the_next_push_keys_to_the_resolved_account() {
    let ctx = Ctx::new(MemorySettings::default());
    let resolver: IdentityResolver = Arc::new(|| Box::pin(async { Some("openai-42".to_string()) }));
    ctx.manager.register_identity_resolver("codex", resolver);

    ctx.manager
        .ingest("codex", quota(Some(40.0), None, None), IngestMode::Push);
    assert!(ctx.persisted("codex:identity:unknown").await);
    tokio::task::yield_now().await;
    tokio::task::yield_now().await;
    ctx.manager
        .ingest("codex", quota(Some(77.0), None, None), IngestMode::Push);

    assert!(ctx.persisted("codex:openai-42").await);
}

/// A snapshot push (the registered push mode) replaces, dropping a window the
/// provider stopped reporting, while resolving identity like a push; adapters
/// without a registered mode keep sparse-merging.
#[tokio::test]
async fn ingest_push_replaces_for_snapshot_adapters_and_merges_for_the_rest() {
    let ctx = Ctx::new(MemorySettings::default());
    ctx.manager
        .register_push_mode("codex", IngestMode::Snapshot);
    ctx.manager.ingest(
        "codex",
        quota(Some(100.0), Some(10.0), Some("a@b.com")),
        IngestMode::Push,
    );
    ctx.manager.ingest(
        "claude",
        quota(Some(100.0), Some(10.0), Some("uuid-1")),
        IngestMode::Pull,
    );

    ctx.manager
        .ingest_push("codex", quota(None, Some(22.0), None));
    ctx.manager
        .ingest_push("claude", quota(None, Some(22.0), Some("uuid-1")));

    assert_eq!(
        ctx.windows("codex"),
        (None, Some(22.0)),
        "stuck session dropped"
    );
    let codex = ctx.manager.get("codex").unwrap();
    assert_eq!(codex.account_identity.as_deref(), Some("a@b.com"));
    assert_eq!(ctx.windows("claude"), (Some(100.0), Some(22.0)));
}

#[path = "manager_refresh_tests.rs"]
mod refresh;

#[path = "manager_order_tests.rs"]
mod order;
