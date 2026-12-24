//! Running a config whose port another server, such as the same config in
//! another checkout, already holds.

use crate::support::spawn_test_server;
use serde_json::{Value, json};

#[tokio::test]
async fn a_start_on_a_port_in_use_is_refused_and_names_the_port() {
    let other_checkout = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = other_checkout.local_addr().unwrap().port();
    let folder = tempfile::tempdir().unwrap();
    std::fs::create_dir(folder.path().join(".mainframe")).unwrap();
    std::fs::write(
        folder.path().join(".mainframe/launch.json"),
        json!({"version": "1", "configurations": [{
            "name": "web", "runtimeExecutable": "/bin/sh", "runtimeArgs": ["-c", "exec sleep 100"],
            "port": port, "preview": true
        }]})
        .to_string(),
    )
    .unwrap();
    let server = spawn_test_server(None).await;
    let path = folder.path().to_string_lossy().into_owned();
    let project = server.create_project(&path).await;

    let response = reqwest::Client::new()
        .post(server.http_url(&format!("/api/projects/{project}/launch/web/start")))
        .send()
        .await
        .unwrap();

    assert_eq!(response.status(), 409);
    assert_eq!(
        response.json::<Value>().await.unwrap()["error"],
        format!(
            "Port {port} is already in use. Stop the server that uses it, then run \"web\" again."
        )
    );
    let launches = &server.ctx.infra.launch_registry;
    let statuses = launches.get(&project, &path).unwrap().get_all_statuses();
    assert!(statuses.is_empty(), "nothing was started: {statuses:?}");
}
