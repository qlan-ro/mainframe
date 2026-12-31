//! Reads by absolute path, outside any project, against the daemon's data folder.
#![cfg(unix)]
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};

use crate::support::{TestServer, spawn_test_server};
use mainframe_types::chat::{Chat, NO_PROJECT_ID, NewChat};
use reqwest::{Client, Response, StatusCode};
use serde_json::{Value, json};

async fn read(server: &TestServer, path: &Path) -> (StatusCode, Value) {
    read_in(server, path, None).await
}

async fn read_in(server: &TestServer, path: &Path, chat: Option<&str>) -> (StatusCode, Value) {
    let mut url = reqwest::Url::parse(&server.http_url("/api/files/external")).unwrap();
    url.query_pairs_mut()
        .append_pair("path", path.to_str().unwrap())
        .extend_pairs(chat.map(|id| ("chatId", id)));
    let response = reqwest::get(url).await.unwrap();
    (response.status(), response.json().await.unwrap())
}

async fn open_html(server: &TestServer, path: &Path) -> StatusCode {
    let request = json!({ "purpose": "source", "path": path });
    post_html(server, "", &request).await.status()
}

async fn post_html(server: &TestServer, document: &str, request: &Value) -> Response {
    let url = server.http_url(&format!("/api/workspace-html{document}"));
    let response = Client::new().post(url).json(request).send().await;
    response.unwrap()
}

async fn create_chat(server: &TestServer, project_id: &str) -> Chat {
    let new = NewChat {
        project_id: project_id.into(),
        adapter_id: "claude".into(),
        scratch_root: Some(
            server
                .ctx
                .core
                .data_dir
                .join("scratch")
                .display()
                .to_string(),
        ),
        ..Default::default()
    };
    let created = server.ctx.core.db.call(move |db| db.chats.create(&new));
    created.await.unwrap()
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

#[tokio::test]
async fn a_chat_without_a_project_opens_the_files_of_its_own_folder() {
    let server = spawn_test_server(None).await;
    let chat = create_chat(&server, NO_PROJECT_ID).await;
    let folder = PathBuf::from(chat.scratch_path.as_deref().unwrap());
    write(folder.join("note.md"), "note");
    write(folder.join("page.html"), "<p>page</p>");
    let outside = tempfile::tempdir().unwrap();
    let elsewhere = write(outside.path().join("note.md"), "note");

    let note = folder.join("note.md");
    for path in [Path::new("note.md"), &note, &elsewhere] {
        let (status, body) = read_in(&server, path, Some(&chat.id)).await;
        assert_eq!(status, StatusCode::OK, "{path:?}");
        assert_eq!(body["data"]["content"], "note", "{path:?}");
    }
    for path in [Path::new("page.html"), &folder.join("page.html")] {
        let mut request = json!({ "purpose": "source", "path": path, "chatId": chat.id });
        let source = post_html(&server, "", &request).await;
        assert_eq!(source.status(), StatusCode::OK, "{path:?}");
        let source = source.json::<Value>().await.unwrap();
        assert_eq!(source["data"]["content"], "<p>page</p>");
        assert_eq!(source["data"]["access"], "external", "read-only");
        request["purpose"] = json!("report");
        let grant = post_html(&server, "", &request).await;
        let grant = grant.json::<Value>().await.unwrap()["data"].take();
        let document = format!("/{}", grant["documentId"].as_str().unwrap());
        let page = post_html(&server, &document, &json!({ "ticket": grant["ticket"] })).await;
        assert!(page.text().await.unwrap().contains("page"), "{path:?}");
    }
}

#[tokio::test]
async fn a_chat_whose_own_folder_is_gone_still_opens_files_elsewhere() {
    let server = spawn_test_server(None).await;
    let chat = create_chat(&server, NO_PROJECT_ID).await;
    let folder = PathBuf::from(chat.scratch_path.as_deref().unwrap());
    write(folder.join("note.md"), "note");
    fs::remove_dir_all(&folder).unwrap();
    let outside = tempfile::tempdir().unwrap();
    let note = write(outside.path().join("note.md"), "note");
    let page = write(outside.path().join("page.html"), "<p>page</p>");

    for (path, expected) in [
        (note, StatusCode::OK),
        (folder.join("note.md"), StatusCode::NOT_FOUND),
        ("note.md".into(), StatusCode::NOT_FOUND),
    ] {
        let (status, _) = read_in(&server, &path, Some(&chat.id)).await;
        assert_eq!(status, expected, "{path:?}");
    }
    for (path, expected) in [
        (page, StatusCode::OK),
        (folder.join("page.html"), StatusCode::NOT_FOUND),
        ("page.html".into(), StatusCode::NOT_FOUND),
    ] {
        let request = json!({ "purpose": "source", "path": path, "chatId": chat.id });
        let status = post_html(&server, "", &request).await.status();
        assert_eq!(status, expected, "{path:?}");
    }
}

#[tokio::test]
async fn a_path_in_a_chats_own_folder_does_not_lead_out_of_it() {
    let server = spawn_test_server(None).await;
    let chat = create_chat(&server, NO_PROJECT_ID).await;
    let folder = PathBuf::from(chat.scratch_path.as_deref().unwrap());
    let data = &server.ctx.core.data_dir;
    write(folder.join("note.md"), "note");
    write(data.join("config.json"), "settings");
    write(data.join("page.html"), "settings");
    let outside = tempfile::tempdir().unwrap();
    for (name, link) in [("note.md", "link.md"), ("page.html", "link.html")] {
        write(folder.with_file_name("other").join(name), "theirs");
        let target = write(outside.path().join(name), "theirs");
        symlink(target, folder.join(link)).unwrap();
    }

    for path in ["../other/note.md", "link.md", "../../config.json"] {
        for path in [PathBuf::from(path), folder.join(path)] {
            let (status, _) = read_in(&server, &path, Some(&chat.id)).await;
            assert_eq!(status, StatusCode::FORBIDDEN, "{path:?}");
        }
    }
    for path in ["../other/page.html", "link.html", "../../page.html"] {
        for path in [PathBuf::from(path), folder.join(path)] {
            let request = json!({ "purpose": "source", "path": path, "chatId": chat.id });
            let status = post_html(&server, "", &request).await.status();
            assert_eq!(status, StatusCode::FORBIDDEN, "{path:?}");
        }
    }
}

#[tokio::test]
async fn only_a_chat_without_a_project_stands_for_its_folder() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    write(dir.path().join("note.md"), "note");
    write(dir.path().join("page.html"), "<p>page</p>");
    let project = server.create_project(dir.path().to_str().unwrap()).await;
    let chat = create_chat(&server, &project).await;
    for (id, expected) in [
        (chat.id.as_str(), StatusCode::BAD_REQUEST),
        ("gone", StatusCode::NOT_FOUND),
    ] {
        let (status, _) = read_in(&server, Path::new("note.md"), Some(id)).await;
        assert_eq!(status, expected, "{id}");
        let request = json!({ "purpose": "source", "path": "page.html", "chatId": id });
        let status = post_html(&server, "", &request).await.status();
        assert_eq!(status, expected, "{id}");
    }
}
