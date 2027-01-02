use super::*;
use std::os::unix::fs::{PermissionsExt, symlink};

#[tokio::test]
async fn children_keep_the_link_path() {
    let (server, id, dir) = project_server().await;
    symlink("subdir", dir.path().join("shortcut")).unwrap();
    std::fs::write(dir.path().join("subdir/note"), "hello").unwrap();
    let (_, body) = get(&server, &format!("/api/projects/{id}/tree?path=shortcut")).await;
    assert_eq!(body["data"][0]["path"], "shortcut/note");
}

#[tokio::test]
async fn links_back_to_a_logical_ancestor_are_omitted() {
    let (server, id, dir) = project_server().await;
    let other = dir.path().join("other");
    std::fs::create_dir(&other).unwrap();
    symlink("../other", dir.path().join("subdir/next")).unwrap();
    symlink("../subdir", other.join("back")).unwrap();
    symlink("..", other.join("root")).unwrap();
    let (_, body) = get(
        &server,
        &format!("/api/projects/{id}/tree?path=subdir/next"),
    )
    .await;
    assert_eq!(body["data"], json!([]));
}

#[tokio::test]
async fn saving_a_read_only_file_explains_the_failure() {
    let (server, id, dir) = project_server().await;
    let path = dir.path().join("hello.txt");
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o444)).unwrap();
    if std::fs::OpenOptions::new().write(true).open(&path).is_ok() {
        return;
    }
    let response = reqwest::Client::new()
        .put(server.http_url(&format!("/api/projects/{id}/files")))
        .json(&json!({"path":"hello.txt","content":"new"}))
        .send()
        .await
        .unwrap();
    let body = response.json::<Value>().await.unwrap();
    assert_eq!(body["error"], "This file is read only");
    assert_eq!(std::fs::read_to_string(path).unwrap(), "hello world\n");
}
