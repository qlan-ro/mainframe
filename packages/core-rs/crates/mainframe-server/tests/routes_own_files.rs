//! What every route that reads or writes a file does with Mainframe's own data
//! folder. The project is the folder above it, as a registered home folder is.
#![allow(clippy::unwrap_used, reason = "Test assertions and scenarios")]

use std::fs;
use std::path::PathBuf;

use reqwest::StatusCode;
use serde_json::{Value, json};
use tempfile::TempDir;

use crate::support::{TestServer, spawn_test_server};

const KEPT: &str = "kept to itself";
const REFUSAL: &str = "Access to this path is not allowed";

struct Home {
    server: TestServer,
    project: String,
    /// The folder of the data folder, and the data folder's name in it.
    data: String,
    /// In the home folder, with a link into the data folder.
    links: TempDir,
}

impl Home {
    async fn new() -> Self {
        let server = spawn_test_server(None).await;
        let data = &server.ctx.core.data_dir;
        for file in [
            "config.json",
            "automation-credentials.json",
            "page.html",
            "scratch/c1/notes.md",
        ] {
            let path = data.join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, KEPT).unwrap();
        }
        let home = data.parent().unwrap().to_owned();
        let links = tempfile::tempdir_in(&home).unwrap();
        std::os::unix::fs::symlink(data.join("config.json"), links.path().join("link.json"))
            .unwrap();
        Self {
            project: server.create_project(home.to_str().unwrap()).await,
            data: data.file_name().unwrap().to_str().unwrap().into(),
            links,
            server,
        }
    }

    fn home(&self) -> PathBuf {
        self.links.path().parent().unwrap().to_owned()
    }

    fn links(&self) -> &str {
        self.links.path().file_name().unwrap().to_str().unwrap()
    }

    /// Paths from the home folder that end in the data folder.
    fn kept(&self) -> [String; 4] {
        let (data, links) = (&self.data, self.links());
        [
            format!("{data}/config.json"),
            format!("{data}/automation-credentials.json"),
            format!("{links}/../{data}/config.json"),
            format!("{links}/link.json"),
        ]
    }

    async fn send(&self, request: reqwest::RequestBuilder) -> (StatusCode, Value) {
        let response = request.send().await.unwrap();
        (response.status(), response.json().await.unwrap())
    }

    async fn get(&self, route: &str, query: &[(&str, &str)]) -> (StatusCode, Value) {
        let url = reqwest::Url::parse_with_params(&self.server.http_url(route), query).unwrap();
        self.send(reqwest::Client::new().get(url)).await
    }
}

fn assert_refused((status, body): (StatusCode, Value), what: &str) {
    assert_eq!(status, StatusCode::FORBIDDEN, "{what}");
    assert_eq!(body["error"], REFUSAL, "{what}");
}

#[tokio::test]
async fn previews_leave_out_the_data_folder_but_show_a_chats_own_files() {
    let home = Home::new().await;
    let files = format!("/api/projects/{}/files", home.project);
    for path in home.kept() {
        let absolute = home.home().join(&path);
        let absolute = absolute.to_str().unwrap();
        assert_refused(home.get(&files, &[("path", &path)]).await, &path);
        let external = home.get("/api/files/external", &[("path", absolute)]).await;
        assert_refused(external, absolute);
    }
    let missing = home.home().join(&home.data).join("missing.json");
    let missing = [("path", missing.to_str().unwrap())];
    assert_refused(home.get("/api/files/external", &missing).await, "missing");

    let notes = format!("{}/scratch/c1/notes.md", home.data);
    let absolute = home.home().join(&notes);
    let external = [("path", absolute.to_str().unwrap())];
    for (_, body) in [
        home.get(&files, &[("path", &notes)]).await,
        home.get("/api/files/external", &external).await,
    ] {
        assert_eq!(body["data"]["content"], KEPT);
    }
}

#[tokio::test]
async fn a_save_leaves_the_data_folder_alone() {
    let home = Home::new().await;
    let url = home
        .server
        .http_url(&format!("/api/projects/{}/files", home.project));
    for path in home.kept() {
        let body = json!({ "path": path, "content": "changed" });
        let put = reqwest::Client::new().put(&url).json(&body);
        assert_refused(home.send(put).await, &path);
        assert_eq!(fs::read_to_string(home.home().join(&path)).unwrap(), KEPT);
    }
    let new = format!("{}/new/a.json", home.data);
    let put = reqwest::Client::new().put(&url);
    let put = put.json(&json!({ "path": new, "content": "x" }));
    assert_refused(home.send(put).await, &new);
    assert!(!home.home().join(&home.data).join("new").exists());
}

#[tokio::test]
async fn a_search_a_page_and_a_diff_leave_it_out_too() {
    let home = Home::new().await;
    let id = &home.project;
    fs::write(home.links.path().join("mine.txt"), KEPT).unwrap();
    let search = format!("/api/projects/{id}/search/content");
    let config = format!("{}/config.json", home.data);
    for (key, value) in [("path", config.as_str()), ("path", home.data.as_str())] {
        let query = [("q", KEPT), ("includeIgnored", "true"), (key, value)];
        assert_refused(home.get(&search, &query).await, value);
    }

    let data = home.home().join(&home.data);
    let init = std::process::Command::new("git")
        .arg("init")
        .arg(&data)
        .output();
    assert!(init.unwrap().status.success());
    let repository = home.server.create_project(data.to_str().unwrap()).await;
    let diff = format!("/api/projects/{repository}/git/diff");
    let query = [("file", "config.json")];
    assert_refused(home.get(&diff, &query).await, "diff");

    let page = data.join("page.html");
    for body in [
        json!({ "purpose": "source", "path": page }),
        json!({ "purpose": "source", "path": page, "projectId": id }),
    ] {
        let url = home.server.http_url("/api/workspace-html");
        let post = reqwest::Client::new().post(url).json(&body);
        assert_refused(home.send(post).await, "page");
    }
}
