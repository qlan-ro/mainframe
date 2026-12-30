use super::*;

fn puller(result: Result<ProviderQuota, &'static str>) -> QuotaPuller {
    Arc::new(move || {
        let result = result.clone().map_err(SeamError::msg);
        Box::pin(async move { result })
    })
}

/// A pull refresh replaces the blob (clearing a dropped window), a failing
/// puller keeps the last-known blob, and no puller returns the last-known blob.
#[tokio::test]
async fn refresh_ingests_the_pull_or_keeps_last_known() {
    let ctx = Ctx::new(MemorySettings::default());
    ctx.manager.ingest(
        "codex",
        quota(Some(100.0), Some(10.0), Some("a@b.com")),
        IngestMode::Push,
    );
    ctx.manager.register_puller(
        "codex",
        IngestMode::Pull,
        puller(Ok(quota(None, Some(22.0), Some("a@b.com")))),
    );
    let got = ctx.manager.refresh("codex").await.unwrap();
    assert_eq!(
        (got.session, got.weekly.map(|w| w.used_percent)),
        (None, Some(22.0))
    );
    assert_eq!(
        ctx.windows("codex"),
        (None, Some(22.0)),
        "pull result stored"
    );

    ctx.manager.ingest(
        "claude",
        quota(Some(60.0), None, Some("uuid-1")),
        IngestMode::Pull,
    );
    ctx.manager
        .register_puller("claude", IngestMode::Pull, puller(Err("spawn failed")));
    let got = ctx.manager.refresh("claude").await.unwrap();
    assert_eq!(got.session.unwrap().used_percent, 60.0);
    assert_eq!(
        ctx.windows("claude"),
        (Some(60.0), None),
        "failure keeps last-known"
    );

    ctx.manager.ingest(
        "gemini",
        quota(Some(40.0), None, Some("g-1")),
        IngestMode::Push,
    );
    let got = ctx.manager.refresh("gemini").await.unwrap();
    assert_eq!(
        got.session.unwrap().used_percent,
        40.0,
        "no puller returns last-known"
    );
}

/// A pull for an account without a plan clears the previous account's quota,
/// and reports nothing where no quota was known.
#[tokio::test]
async fn refresh_for_an_account_without_a_plan_clears_only_a_known_quota() {
    let ctx = Ctx::new(MemorySettings::default());
    ctx.manager.register_puller(
        "codex",
        IngestMode::Pull,
        puller(Ok(quota(None, None, Some("apiKey")))),
    );
    assert!(ctx.manager.refresh("codex").await.is_none());
    assert!(ctx.events.lock().unwrap().is_empty());

    ctx.manager.ingest(
        "codex",
        quota(None, Some(95.0), Some("a@b.com")),
        IngestMode::Pull,
    );
    ctx.manager.refresh("codex").await;

    assert_eq!(ctx.windows("codex"), (None, None));
    let cleared = ctx.manager.get("codex").unwrap();
    assert_eq!(cleared.status, ProviderQuotaStatus::Unknown);
}

async fn persist(settings: &MemorySettings, identity: &str, observed_at: i64, used: f64) {
    let blob = ProviderQuota {
        observed_at,
        ..quota(Some(used), None, Some(identity))
    };
    let key = format!("claude:{identity}");
    settings
        .set("quota", &key, &serde_json::to_string(&blob).unwrap())
        .await
        .unwrap();
}

/// Boot rehydrates the newest-observed blob per adapter unless a resolver names
/// a persisted account; unparseable blobs are skipped and a failing store boots empty.
#[tokio::test]
async fn load_from_disk_selects_the_current_blob_per_adapter() {
    let resolved = |identity: Option<&'static str>| -> IdentityResolver {
        Arc::new(move || Box::pin(async move { identity.map(str::to_string) }))
    };
    for (name, resolver, expected) in [
        ("no resolver", None, 70.0),
        ("resolver without identity", Some(resolved(None)), 70.0),
        (
            "resolver names the older account",
            Some(resolved(Some("uuid-old"))),
            20.0,
        ),
    ] {
        let settings = MemorySettings::default();
        persist(&settings, "uuid-old", NOW - 10_000, 20.0).await;
        persist(&settings, "uuid-new", NOW - 1_000, 70.0).await;
        settings
            .set("quota", "claude:uuid-bad", "not-json")
            .await
            .unwrap();
        let ctx = Ctx::new(settings);
        if let Some(resolver) = resolver {
            ctx.manager.register_identity_resolver("claude", resolver);
        }
        ctx.manager.load_from_disk().await;
        assert_eq!(ctx.windows("claude").0, Some(expected), "{name}");
    }

    let manager = QuotaManager::new(QuotaManagerDeps {
        settings: Arc::new(crate::settings::test_support::FailingSettings),
        emit_event: Box::new(|_| {}),
        now: Some(Box::new(|| NOW)),
    });
    manager.load_from_disk().await;
    assert!(manager.get("claude").is_none());
}
