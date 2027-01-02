use std::path::Path;

use super::*;
use crate::git_fixture;
use crate::support::helpers::{init_repo, run_git};

fn write_report(folder: &Path, name: &str) {
    fs::write(folder.join("report.html"), format!("<p>in {name}</p>")).unwrap();
}

fn with_report(repo: tempfile::TempDir, name: &str) -> tempfile::TempDir {
    write_report(repo.path(), name);
    repo
}

async fn assert_opens(server: &TestServer, request: impl Fn(&str) -> Value, name: &str) -> String {
    let source = data(post(server, &request("source")).await).await;
    assert_eq!(source["content"], format!("<p>in {name}</p>"));
    for purpose in ["preview", "report"] {
        let grant = data(post(server, &request(purpose)).await).await;
        assert_eq!(grant["access"], source["access"], "{purpose}");
        let opened = redeem(server, &grant).await;
        assert_eq!(opened.status(), StatusCode::OK, "{purpose}");
        let opened = opened.text().await.unwrap();
        assert!(opened.contains(&format!("in {name}")), "{opened}");
    }
    source["access"].as_str().unwrap().to_owned()
}

#[tokio::test]
async fn a_picked_folder_is_opened_until_it_leaves_the_project() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_picked_folder_is_opened_until_it_leaves_the_project",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let [first, linked, outside] =
        ["first", "linked", "outside"].map(|name| with_report(init_repo(), name));
    let tree = linked.path().join("tree");
    let add = ["worktree", "add", "-b", "wt", tree.to_str().unwrap()];
    run_git(linked.path(), &add);
    write_report(&tree, "tree");
    let http = Client::new();
    let named = http
        .post(server.http_url("/api/projects/named"))
        .json(&json!({"name":"Shop","folders":[first.path(), linked.path()]}));
    let project = data(named.send().await.unwrap()).await["id"].take();
    let request = |purpose: &str, folder: &Path| json!({"purpose":purpose,"path":"report.html","projectId":project,"folder":folder});

    for (folder, name, access) in [
        (linked.path(), "linked", "project"),
        (&tree, "tree", "worktree"),
    ] {
        let opened = assert_opens(&server, |purpose| request(purpose, folder), name);
        assert_eq!(opened.await, access);
    }
    let mut with_chat = request("source", linked.path());
    with_chat["chatId"] = json!("chat");
    for refused in [request("source", outside.path()), with_chat] {
        failure(post(&server, &refused).await, StatusCode::BAD_REQUEST).await;
    }
    let pending = data(post(&server, &request("preview", linked.path())).await).await;
    let folders = format!("/api/projects/{}/folders", project.as_str().unwrap());
    let unlink = http
        .put(server.http_url(&folders))
        .json(&json!({"folders":[first.path()],"expectedFolders":[first.path(),linked.path()]}));
    assert_eq!(unlink.send().await.unwrap().status(), StatusCode::OK);
    failure(redeem(&server, &pending).await, StatusCode::BAD_REQUEST).await;
}
