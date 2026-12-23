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
