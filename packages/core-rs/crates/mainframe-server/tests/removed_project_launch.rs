//! A removed project is off every screen, so a launch it left running could not be stopped.

use crate::support::{TestServer, spawn_test_server};
use mainframe_launch::LaunchManager;
use mainframe_types::launch::LaunchProcessStatus;
use serde_json::json;
use std::sync::Arc;

async fn launched(server: &TestServer, folder: &tempfile::TempDir) -> (String, Arc<LaunchManager>) {
    std::fs::create_dir(folder.path().join(".mainframe")).unwrap();
    let config = json!({"version": "1", "configurations": [{
        "name": "web", "runtimeExecutable": "/bin/sh", "runtimeArgs": ["-c", "exec sleep 100"],
        "port": null
    }]});
    std::fs::write(
        folder.path().join(".mainframe/launch.json"),
        config.to_string(),
    )
    .unwrap();
    let path = folder.path().to_string_lossy().into_owned();
    let project = server.create_project(&path).await;
    let start = server.http_url(&format!("/api/projects/{project}/launch/web/start"));
    let response = reqwest::Client::new().post(start).send().await.unwrap();
    assert_eq!(response.status(), 200);
    let launches = &server.ctx.infra.launch_registry;
    let manager = launches.get(&project, &path).unwrap();
    (project, manager)
}

#[tokio::test]
async fn removing_a_project_stops_its_launches_and_no_others() {
    let server = spawn_test_server(None).await;
    let folders = [tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap()];
    let (removed, gone) = launched(&server, &folders[0]).await;
    let (_, kept) = launched(&server, &folders[1]).await;

    let url = server.http_url(&format!("/api/projects/{removed}"));
    let response = reqwest::Client::new().delete(url).send().await.unwrap();

    assert_eq!(response.status(), 200);
    assert_eq!(gone.get_status("web"), LaunchProcessStatus::Stopped);
    assert_eq!(kept.get_status("web"), LaunchProcessStatus::Running);
    kept.stop_all().await;
}
