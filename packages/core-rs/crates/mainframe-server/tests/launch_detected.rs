//! What a project without a `launch.json` offers to launch by itself.

use crate::support::spawn_test_server;
use serde_json::{Value, json};

#[tokio::test]
async fn the_scripts_are_listed_without_a_launch_file_and_only_until_there_is_one() {
    let folder = tempfile::tempdir().unwrap();
    let web = folder.path().join("apps/web");
    std::fs::create_dir_all(&web).unwrap();
    std::fs::write(web.join("package.json"), r#"{"scripts":{"dev":"vite"}}"#).unwrap();
    let server = spawn_test_server(None).await;
    let project = server
        .create_project(&folder.path().to_string_lossy())
        .await;
    let read = async |what: &str| -> Value {
        let url = server.http_url(&format!("/api/projects/{project}/launch/{what}"));
        let answer = reqwest::get(url).await.unwrap();
        answer.json::<Value>().await.unwrap()["data"].take()
    };

    let listed = read("configs").await;
    assert_eq!(listed[0]["name"], "dev apps/web", "{listed}");
    let status = read("status").await;
    assert_eq!(status["statuses"], json!({}), "reading starts nothing");

    std::fs::create_dir(folder.path().join(".mainframe")).unwrap();
    let own = json!({"version": "1", "configurations": [
        {"name": "web", "runtimeExecutable": "vite", "runtimeArgs": [], "port": null}
    ]});
    std::fs::write(
        folder.path().join(".mainframe/launch.json"),
        own.to_string(),
    )
    .unwrap();
    let listed = read("configs").await;
    assert_eq!(listed.as_array().unwrap().len(), 1, "{listed}");
    assert_eq!(listed[0]["name"], "web");
}
