use std::os::unix::fs::PermissionsExt as _;
use std::time::Duration;

use mainframe_types::events::DaemonEvent;
use mainframe_types::settings::ResolvedExecutableSource;

use super::*;
use crate::routes::route_test_support::RouteClient;
use crate::wiring::refresh::DaemonRefreshDeps;

/// The mock adapter always calls itself installed, so only an honest check of
/// the configured path can say otherwise.
#[tokio::test]
async fn saving_an_executable_path_checks_the_provider_again_and_announces_the_verdict() {
    let ctx = AppCtx::test_ctx();
    let registry = &ctx.core.adapter_registry;
    registry.register(Arc::new(mainframe_adapter_mock::MockCliAdapter::default()));
    registry.seed_static_snapshots();
    registry.configure_refresh(Arc::new(DaemonRefreshDeps {
        db: ctx.core.db.clone(),
        broadcast: ctx.core.broadcast.clone(),
        resolved_path: ctx.core.resolved_path.clone(),
    }));
    registry.allow_refresh();
    registry.refresh_all().await;
    let mut events = ctx.core.broadcast.subscribe();
    let client = RouteClient::start(Arc::clone(&ctx)).await;

    let dir = tempfile::tempdir().unwrap();
    let cli = dir.path().join("cli");
    std::fs::write(&cli, "#!/bin/sh\necho 1.2.3\n").unwrap();
    std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o755)).unwrap();
    let missing = dir.path().join("missing");

    let config = Some(ResolvedExecutableSource::Config);
    let fallback = Some(ResolvedExecutableSource::Fallback);
    for (path, expected) in [
        (missing.to_string_lossy(), (Some(false), config)),
        (cli.to_string_lossy(), (Some(true), config)),
        ("".into(), (Some(true), fallback)),
    ] {
        let body = json!({ "executablePath": path });
        let (status, _) = client
            .send("PUT /api/settings/providers/mock-cli", body)
            .await;
        assert_eq!(status, StatusCode::OK);
        let verdict = async {
            loop {
                if let DaemonEvent::AdapterModelsUpdated {
                    installed,
                    executable_source,
                    ..
                } = events.recv().await.unwrap()
                    && (installed, executable_source) == expected
                {
                    return;
                }
            }
        };
        tokio::time::timeout(Duration::from_secs(10), verdict)
            .await
            .unwrap_or_else(|_| panic!("no {expected:?} for {path:?}"));
    }
}

/// A CLI that reports its version only once the other one has started too.
fn waiting_cli(dir: &std::path::Path, own: &str, other: &str) -> String {
    let cli = dir.join(own);
    let body = format!(
        "#!/bin/sh\ncd '{}'\ntouch {own}.started\nfor _ in $(seq 100); do\n[ -e {other}.started ] && echo 1.2.3 && exit 0\nsleep 0.02\ndone\nexit 1\n",
        dir.display()
    );
    std::fs::write(&cli, body).unwrap();
    std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o755)).unwrap();
    cli.to_string_lossy().into_owned()
}

/// One slow CLI must not hold up the others, on the settings page or at boot.
#[tokio::test]
async fn every_provider_is_probed_at_the_same_time() {
    use mainframe_adapter_mock::MockCliAdapter;

    let ctx = AppCtx::test_ctx();
    let registry = &ctx.core.adapter_registry;
    registry.register(Arc::new(MockCliAdapter::default()));
    registry.register(Arc::new(
        MockCliAdapter::default().with_identity("mock-cli-b", "Mock B"),
    ));
    registry.seed_static_snapshots();
    let dir = tempfile::tempdir().unwrap();
    let set = |id: &'static str, cli: String| {
        let db = ctx.core.db.clone();
        async move {
            db.call(move |db| {
                db.settings
                    .set("provider", &format!("{id}.executablePath"), &cli)
            })
            .await
            .unwrap();
        }
    };
    set("mock-cli", waiting_cli(dir.path(), "a", "b")).await;
    set("mock-cli-b", waiting_cli(dir.path(), "b", "a")).await;

    let client = RouteClient::start(Arc::clone(&ctx)).await;
    let providers = client.data("GET /api/settings/providers", "").await;
    for id in ["mock-cli", "mock-cli-b"] {
        assert_eq!(providers[id]["resolvedExecutable"]["version"], "1.2.3");
    }

    for name in ["a.started", "b.started"] {
        std::fs::remove_file(dir.path().join(name)).unwrap();
    }
    registry.configure_refresh(Arc::new(DaemonRefreshDeps {
        db: ctx.core.db.clone(),
        broadcast: ctx.core.broadcast.clone(),
        resolved_path: ctx.core.resolved_path.clone(),
    }));
    registry.allow_refresh();
    registry.refresh_all().await;
    for adapter in registry.get_snapshots() {
        assert_eq!(adapter.version.as_deref(), Some("1.2.3"), "{}", adapter.id);
    }
}

#[tokio::test]
async fn a_worker_remembers_that_the_proxy_ran_after_it_stopped() {
    let ctx = AppCtx::test_ctx();
    let deps = DaemonRefreshDeps {
        db: ctx.core.db.clone(),
        broadcast: ctx.core.broadcast.clone(),
        resolved_path: ctx.core.resolved_path.clone(),
    };
    let client = RouteClient::start(Arc::clone(&ctx)).await;
    let catalog = |id: &str| -> DaemonEvent {
        serde_json::from_value(json!({
            "type": "adapter.models.updated", "adapterId": "claude", "modelsRevision": 1,
            "models": [{ "id": id, "label": id }],
        }))
        .unwrap()
    };
    let ever_ran = async || {
        let (_, body) = client.send("GET /api/settings/providers", json!({})).await;
        body["data"]["claude"]["cliproxyEverRan"].clone()
    };

    mainframe_adapter_api::RefreshDeps::emit_event(&deps, catalog("opus"));
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(ever_ran().await, Value::Null);

    mainframe_adapter_api::RefreshDeps::emit_event(&deps, catalog("cliproxy/kimi-k3"));
    let remembered = async {
        while ever_ran().await != "true" {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    };
    tokio::time::timeout(Duration::from_secs(5), remembered)
        .await
        .unwrap();
    mainframe_adapter_api::RefreshDeps::emit_event(&deps, catalog("opus"));
    assert_eq!(ever_ran().await, "true");
}
