//! Reads by absolute path, outside any project, against the daemon's data folder.
#![cfg(unix)]
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

use crate::support::{TestServer, spawn_test_server};
use reqwest::{Client, StatusCode};
use serde_json::{Value, json};

async fn read(server: &TestServer, path: &Path) -> (StatusCode, Value) {
    let mut url = reqwest::Url::parse(&server.http_url("/api/files/external")).unwrap();
    url.query_pairs_mut()
        .append_pair("path", path.to_str().unwrap());
    let response = reqwest::get(url).await.unwrap();
    (response.status(), response.json().await.unwrap())
}

async fn open_html(server: &TestServer, path: &Path) -> StatusCode {
    let request = json!({ "purpose": "source", "path": path });
    let url = server.http_url("/api/workspace-html");
    let response = Client::new().post(url).json(&request).send().await;
    response.unwrap().status()
}

fn write(path: PathBuf, content: &str) -> PathBuf {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(&path, content).unwrap();
    path
}

#[tokio::test]
async fn the_data_folder_does_not_open() {
    let server = spawn_test_server(None).await;
    let data = server.ctx.core.data_dir.canonicalize().unwrap();
    let outside = tempfile::tempdir().unwrap();
    let config = write(data.join("config.json"), "settings");
    let page = write(data.join("page.html"), "<p>page</p>");
    let link = outside.path().join("link.json");
    symlink(&config, &link).unwrap();
    let folder = outside.path().join("folder");
    symlink(&data, &folder).unwrap();
    let nested = write(data.join("scratch/chat/note.txt"), "note");
    let other = nested.with_file_name("other.json");
    symlink(&config, &other).unwrap();

    let mut names = vec![
        config,
        link,
        folder.join("config.json"),
        folder.join("scratch/../config.json"),
        other,
        data.join("missing.json"),
        write(data.join("codex-home/config.toml"), "settings"),
        data.join("attachments/../config.json"),
        write(data.join("attachments.json"), "list"),
    ];
    if cfg!(target_os = "macos") {
        let volume = Path::new("/System/Volumes/Data");
        names.push(
            volume
                .join(data.strip_prefix("/").unwrap())
                .join("config.json"),
        );
    }
    for name in names {
        let (status, body) = read(&server, &name).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{name:?}");
        let error = "Access to this path is not allowed";
        assert_eq!(body, json!({ "success": false, "error": error }));
    }
    for name in [page, folder.join("page.html")] {
        let status = open_html(&server, &name).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{name:?}");
    }
}

#[tokio::test]
async fn files_of_chats_and_files_elsewhere_still_open() {
    let server = spawn_test_server(None).await;
    let data = server.ctx.core.data_dir.clone();
    let outside = tempfile::tempdir().unwrap();
    for folder in [
        data.join("scratch/chat"),
        data.join("attachments/chat"),
        data.join("codex-home/generated_images/thread"),
        outside.path().to_path_buf(),
    ] {
        let note = write(folder.join("note.txt"), "note");
        let (status, body) = read(&server, &note).await;
        assert_eq!(status, StatusCode::OK, "{note:?}");
        assert_eq!(body["data"]["content"], "note");
        let page = write(folder.join("page.html"), "<p>page</p>");
        assert_eq!(open_html(&server, &page).await, StatusCode::OK, "{page:?}");
    }
}
