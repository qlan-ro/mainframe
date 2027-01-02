//! Boot integration for the launch, plugin, and LSP surfaces: assembles the
//! daemon through `Bootstrap` (bind + build, as `mainframe-daemon` does),
//! serves `build_app` over the result, and asserts the happy paths of
//! `/api/projects/:id/launch/status`, `/api/plugins`, and `/api/lsp/languages`.
//!
//! Integration tests are only built under `cargo test`, so `unwrap`/`expect` are
//! permitted here (RUST RULES `#[cfg(test)]` exemption).
#![allow(clippy::too_many_lines, reason = "Test assertions and scenarios")]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use axum::Router;
use mainframe_plugins::{PluginContext, PluginError};
use mainframe_server::bootstrap::{BootError, Bootstrap};
use mainframe_server::{AppCtx, build_app, spawn_broadcast_pump};
use mainframe_types::plugin::PluginManifest;
use std::{net::SocketAddr, path::Path, sync::Arc};

async fn demo_plugin(_ctx: Arc<PluginContext>) -> Result<Router<()>, PluginError> {
    Ok(Router::new())
}

fn manifest(id: &str) -> PluginManifest {
    PluginManifest {
        id: id.into(),
        name: id.into(),
        version: "1.0.0".into(),
        description: None,
        author: None,
        license: None,
        capabilities: vec![],
        ui: None,
        adapter: None,
        commands: None,
    }
}

fn bootstrap(data_dir: &Path, config_dir: &Path) -> Bootstrap {
    let config = mainframe_runtime::config::MainframeConfig {
        port: 0,
        data_dir: data_dir.to_string_lossy().into_owned(),
        tunnel: None,
        tunnel_url: None,
        tunnel_token: None,
        auth_secret: None,
    };
    let paths = mainframe_runtime::config::boot_paths(&config, config_dir);
    let path = mainframe_runtime::ResolvedPath::from_value("/usr/bin:/bin");
    Bootstrap::new(config, paths, path, None, "test".into())
}

async fn boot(data_dir: &Path, config_dir: &Path) -> Arc<AppCtx> {
    let bound = bootstrap(data_dir, config_dir).bind().await.unwrap();
    bound.build().await.unwrap().ctx.clone()
}

#[tokio::test]
async fn a_second_daemon_on_the_same_data_folder_is_refused_before_it_opens_anything() {
    let [data, config] = [(); 2].map(|()| tempfile::tempdir().unwrap());
    let running = bootstrap(data.path(), config.path()).in_app(true);
    let running = running.bind().await.unwrap().build().await.unwrap();
    std::fs::remove_file(data.path().join("mainframe.db")).unwrap();

    let refused = bootstrap(data.path(), config.path()).bind().await;

    let refused = refused.err().unwrap().to_string();
    assert!(
        refused.starts_with("The Mainframe app already"),
        "{refused}"
    );
    assert!(!data.path().join("mainframe.db").exists());
    drop(running);
    bootstrap(data.path(), config.path()).bind().await.unwrap();
}

#[tokio::test]
async fn a_database_that_can_move_between_two_folders_has_one_daemon() {
    for moves_first in [true, false] {
        let [moved, data] = [(); 2].map(|()| tempfile::tempdir().unwrap());
        let daemons = [(data.path(), data.path()), (moved.path(), data.path())];
        let [first, second] = if moves_first { [1, 0] } else { [0, 1] };
        let bind = |(data, config)| bootstrap(data, config).bind();

        let running = bind(daemons[first]).await.unwrap();
        let refused = bind(daemons[second]).await;

        let in_use = matches!(refused, Err(BootError::DataFolderInUse { .. }));
        assert!(in_use, "moves_first={moves_first}");
        drop(running);
    }
}

#[cfg(unix)]
#[tokio::test]
async fn one_folder_under_two_names_does_not_stop_its_own_daemon() {
    let root = tempfile::tempdir().unwrap();
    let [data, config] = ["data", "config"].map(|name| root.path().join(name));
    std::fs::create_dir(&data).unwrap();
    std::os::unix::fs::symlink(&data, &config).unwrap();

    bootstrap(&data, &config).bind().await.unwrap();
}

#[tokio::test]
async fn settings_kept_outside_the_data_folder_are_refused_too() {
    let data_dir = tempfile::tempdir().unwrap();
    let config_dir = tempfile::tempdir().unwrap();
    let ctx = boot(data_dir.path(), config_dir.path()).await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let app = build_app(ctx).into_make_service_with_connect_info::<SocketAddr>();
    tokio::spawn(async move { axum::serve(listener, app).await });
    for folder in [&data_dir, &config_dir] {
        let settings = folder.path().join("config.json");
        std::fs::write(&settings, "{}").unwrap();
        let url = format!(
            "http://{addr}/api/files/external?path={}",
            settings.display()
        );
        let status = reqwest::get(url).await.unwrap().status();
        assert_eq!(status, reqwest::StatusCode::FORBIDDEN, "{settings:?}");
    }
}

#[tokio::test]
async fn boot_serves_launch_plugins_and_lsp_happy_paths() {
    let data_dir = tempfile::tempdir().unwrap();
    let ctx = boot(data_dir.path(), data_dir.path()).await;
    let project = ctx
        .core
        .db
        .call(|d| d.projects.create("/tmp/boot-routes-test", Some("Boot")))
        .await
        .unwrap();
    let project_id = project.id;
    ctx.infra
        .plugin_manager
        .load_builtin(manifest("demo"), data_dir.path().to_path_buf(), demo_plugin)
        .await
        .unwrap();
    spawn_broadcast_pump(Arc::clone(&ctx));

    let app = build_app(Arc::clone(&ctx));
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel::<()>();
    let server = tokio::spawn(async move {
        axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async {
            let _ = shutdown_rx.await;
        })
        .await
    });
    let base = format!("http://{addr}");

    // --- /api/projects/:id/launch/status ---
    let launch: serde_json::Value =
        reqwest::get(format!("{base}/api/projects/{project_id}/launch/status"))
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
    assert_eq!(launch["success"], true);
    assert_eq!(launch["data"]["effectivePath"], "/tmp/boot-routes-test");
    assert_eq!(launch["data"]["statuses"], serde_json::json!({}));

    // --- /api/plugins ---
    let plugins_resp = reqwest::get(format!("{base}/api/plugins")).await.unwrap();
    assert_eq!(plugins_resp.status(), reqwest::StatusCode::OK);
    let plugins: serde_json::Value = plugins_resp.json().await.unwrap();
    let list = plugins["plugins"].as_array().unwrap();
    assert!(
        list.iter().any(|p| p["id"] == "demo"),
        "expected the loaded builtin to be listed: {plugins}"
    );

    let adapters: serde_json::Value = reqwest::get(format!("{base}/api/adapters"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    for (id, name) in [("agy", "Google Antigravity"), ("grok", "Grok")] {
        assert!(list.iter().any(|p| p["id"] == id), "no {id} plugin");
        let adapter = adapters["data"]
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["id"] == id)
            .unwrap();
        assert_eq!(adapter["name"], name);
        assert_eq!(adapter["models"], serde_json::json!([]));
        assert_eq!(adapter["installed"], false);
    }

    // --- /api/lsp/languages ---
    let lsp: serde_json::Value =
        reqwest::get(format!("{base}/api/lsp/languages?projectId={project_id}"))
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
    assert_eq!(lsp["success"], true);
    assert!(
        lsp["data"]["languages"].is_array(),
        "languages must be an array: {lsp}"
    );

    for query in ["", "?projectId="] {
        let bad = reqwest::get(format!("{base}/api/lsp/languages{query}"))
            .await
            .unwrap();
        assert_eq!(bad.status(), reqwest::StatusCode::BAD_REQUEST);
        assert_eq!(
            bad.json::<serde_json::Value>().await.unwrap()["error"],
            "projectId is required"
        );
    }

    let _ = shutdown_tx.send(());
    server.await.unwrap().expect("server exits cleanly");
}
