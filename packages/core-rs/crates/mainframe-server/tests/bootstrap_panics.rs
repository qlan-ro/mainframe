//! Agents outlive a panic the daemon survives, and never one that ends it.
#![cfg(unix)]

use std::panic::AssertUnwindSafe;
use std::sync::Arc;
use std::time::Duration;

use futures_util::FutureExt;
use mainframe_adapter_api::AdapterSession;
use mainframe_server::bootstrap::{Bootstrap, Daemon};
use mainframe_types::adapter::{SessionOptions, SessionSpawnOptions};

async fn daemon_with_an_agent(dir: &std::path::Path) -> (Daemon, Arc<dyn AdapterSession>) {
    let config = mainframe_runtime::config::MainframeConfig {
        port: 0,
        data_dir: dir.to_string_lossy().into_owned(),
        tunnel: None,
        tunnel_url: None,
        tunnel_token: None,
        auth_secret: None,
    };
    let paths = mainframe_runtime::config::boot_paths(&config, dir);
    let path = mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin");
    let bootstrap = Bootstrap::new(config, paths, path, None, "test".into());
    let daemon = bootstrap.bind().await.unwrap().build().await.unwrap();

    let exe = dir.join("claude-model-cli");
    mainframe_runtime::test_support::write_python_script(
        &exe,
        include_str!("support/claude_model_cli.py"),
    )
    .unwrap();
    std::fs::write(dir.join("configured-model"), "claude-opus-5-5").unwrap();
    let claude = daemon.ctx.core.adapter_registry.get("claude").unwrap();
    let session = claude.create_session(SessionOptions {
        mainframe_chat_id: "chat".into(),
        project_path: dir.to_string_lossy().into_owned(),
        ..Default::default()
    });
    let options: SessionSpawnOptions =
        serde_json::from_value(serde_json::json!({ "executablePath": exe })).unwrap();
    session.spawn(Some(options), None).await.unwrap();
    assert!(session.is_spawned());
    (daemon, session)
}

async fn stops_within(session: &Arc<dyn AdapterSession>, limit: Duration) -> bool {
    let stopped = async || !session.is_spawned();
    mainframe_runtime::test_support::poll_until(limit, Duration::from_millis(20), stopped)
        .await
        .is_ok()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_panic_in_one_task_leaves_the_agents_running() {
    let dir = tempfile::tempdir().unwrap();
    let (_daemon, session) = daemon_with_an_agent(dir.path()).await;

    let task = tokio::spawn(async { panic!("one task failed") }).await;

    assert!(task.unwrap_err().is_panic());
    assert!(!stops_within(&session, Duration::from_secs(1)).await);
    session.kill().await.unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_panic_that_ends_the_daemon_stops_the_agents_first() {
    let dir = tempfile::tempdir().unwrap();
    let (daemon, session) = daemon_with_an_agent(dir.path()).await;

    let served = AssertUnwindSafe(daemon.serve(async { panic!("the daemon failed") }));

    assert!(served.catch_unwind().await.is_err());
    assert!(!session.is_spawned());
}
