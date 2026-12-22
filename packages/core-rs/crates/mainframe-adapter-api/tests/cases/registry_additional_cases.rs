#[tokio::test]
async fn refresh_allowlist_keeps_other_adapters_on_static_catalogs() {
    let reg = AdapterRegistry::new();
    let real = Arc::new(FakeAdapter::new());
    let mut replay = FakeAdapter::new();
    replay.id = "mock-cli".into();
    let replay = Arc::new(replay);
    reg.register(real.clone());
    reg.register(replay.clone());
    reg.seed_static_snapshots();
    reg.configure_refresh(Arc::new(FakeDeps {
        resolve_path: None,
        run_result: ok_run("cli 2.0.0"),
        events: Arc::new(Mutex::new(Vec::new())),
    }));
    reg.allow_refresh_for(["mock-cli".into()]);
    reg.refresh_all().await;
    reg.list().await;
    assert_eq!(real.probe_count(), 0);
    assert!(replay.probe_count() > 0);
}

#[tokio::test]
async fn force_refresh_re_probes_an_adapter_past_its_successful_refresh() {
    let mut fa = FakeAdapter::new();
    fa.probe_result = Some(vec![model("live", "Live")]);
    let a = Arc::new(fa);
    let events = Arc::new(Mutex::new(Vec::new()));
    let reg = AdapterRegistry::new();
    reg.register(a.clone());
    reg.seed_static_snapshots();
    reg.configure_refresh(Arc::new(FakeDeps {
        resolve_path: Some("/abs/claude".into()),
        run_result: ok_run("claude 2.0.0"),
        events: events.clone(),
    }));
    reg.allow_refresh();
    reg.refresh_all().await;
    reg.refresh_all().await; // latched: no second probe
    assert_eq!(a.probe_count(), 1);

    reg.force_refresh("claude").await.unwrap();
    assert_eq!(a.probe_count(), 2);
    assert_eq!(reg.get_snapshots()[0].models_revision, Some(3));
    assert_eq!(events.lock().unwrap().len(), 2);
    // Unknown ids are a no-op.
    reg.force_refresh("nope").await.unwrap();
}

#[tokio::test]
async fn announces_an_install_found_even_when_no_live_catalog_arrives() {
    let mut fa = FakeAdapter::new();
    fa.probe_result = None;
    let a = Arc::new(fa);
    let events = Arc::new(Mutex::new(Vec::new()));
    let reg = AdapterRegistry::new();
    reg.register(a.clone());
    reg.seed_static_snapshots();
    reg.configure_refresh(Arc::new(FakeDeps {
        resolve_path: Some("/abs/claude".into()),
        run_result: ok_run("claude 2.0.0"),
        events: events.clone(),
    }));
    reg.allow_refresh();
    reg.refresh_all().await;

    let info = reg.get_snapshots()[0].clone();
    assert!(info.installed);
    assert_eq!(info.catalog_source, Some(CatalogSource::Fallback));
    let recorded = events.lock().unwrap();
    assert_eq!(recorded.len(), 1);
    match &recorded[0] {
        DaemonEvent::AdapterModelsUpdated {
            installed,
            models_revision,
            ..
        } => {
            assert_eq!(*installed, Some(true));
            assert_eq!(*models_revision, 1);
        }
        other => panic!("unexpected event: {other:?}"),
    }
}

/// Holds the first `--version` probe until released, so a refresh stays in flight.
struct HeldDeps {
    runs: AtomicUsize,
    started: Arc<tokio::sync::Notify>,
    release: Arc<tokio::sync::Notify>,
}
impl Runner for HeldDeps {
    fn run(
        &self,
        _cmd: String,
        _args: Vec<String>,
        _timeout: std::time::Duration,
    ) -> BoxFuture<'_, RunResult> {
        let first = self.runs.fetch_add(1, Ordering::SeqCst) == 0;
        Box::pin(async move {
            if first {
                self.started.notify_one();
                self.release.notified().await;
            }
            ok_run("claude 2.0.0")
        })
    }
}
impl RefreshDeps for HeldDeps {
    fn resolve_executable_path(&self, _adapter_id: String) -> BoxFuture<'_, Option<String>> {
        Box::pin(async { None })
    }
    fn emit_event(&self, _event: DaemonEvent) {}
}

#[tokio::test]
async fn force_refresh_runs_after_a_refresh_already_in_flight_instead_of_joining_it() {
    let mut fa = FakeAdapter::new();
    fa.probe_result = Some(vec![model("live", "Live")]);
    let a = Arc::new(fa);
    let reg = Arc::new(AdapterRegistry::new());
    reg.register(a.clone());
    reg.seed_static_snapshots();
    let (started, release) = (Arc::default(), Arc::<tokio::sync::Notify>::default());
    reg.configure_refresh(Arc::new(HeldDeps {
        runs: AtomicUsize::new(0),
        started: Arc::clone(&started),
        release: Arc::clone(&release),
    }));
    reg.allow_refresh();
    let boot = tokio::spawn({
        let reg = Arc::clone(&reg);
        async move { reg.refresh_all().await }
    });
    started.notified().await;
    let forced = tokio::spawn({
        let reg = Arc::clone(&reg);
        async move { reg.force_refresh("claude").await }
    });
    tokio::task::yield_now().await;
    release.notify_one();
    boot.await.unwrap();
    forced.await.unwrap().unwrap();
    assert_eq!(a.probe_count(), 2);
}
