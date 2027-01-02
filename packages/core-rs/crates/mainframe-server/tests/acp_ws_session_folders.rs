//! Selecting a linked working folder on `session/new` and keeping it on reopen (#636).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::collections::BTreeSet;
use std::sync::Arc;

use mainframe_adapter_mock::MockCliAdapter;
use serde_json::{Value, json};
use support::facade::{FacadeServer, connect, request, spawn_facade_server};

async fn mock_server() -> FacadeServer {
    spawn_facade_server(Arc::new(MockCliAdapter::default())).await
}

fn dir_string(dir: &tempfile::TempDir) -> String {
    dir.path().to_string_lossy().into_owned()
}

async fn create_named_project(
    http: &reqwest::Client,
    facade: &FacadeServer,
    folders: &[&str],
) -> String {
    let url = facade.server.http_url("/api/projects/named");
    let body: Value = http
        .post(url)
        .json(&json!({ "name": "Northwind", "folders": folders }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    body["data"]["id"].as_str().expect("project id").to_owned()
}

async fn select_folders(
    facade: &FacadeServer,
    project_id: &str,
    website: &str,
    brochures: &str,
) -> (String, String) {
    let (mut ws, _) = connect(facade, json!({})).await;
    let pick_second = json!({
        "cwd": format!("{brochures}/"),
        "mcpServers": [],
        "_meta": { "_mainframe.dev": { "projectId": project_id } },
    });
    let reply = request(&mut ws, 1, "session/new", pick_second).await;
    let second_chat = reply["result"]["sessionId"]
        .as_str()
        .expect("created second")
        .to_owned();

    let pick_first = json!({
        "cwd": website,
        "mcpServers": [],
        "_meta": { "_mainframe.dev": { "projectId": project_id } },
    });
    let first_reply = request(&mut ws, 2, "session/new", pick_first).await;
    let first_chat = first_reply["result"]["sessionId"]
        .as_str()
        .expect("created first")
        .to_owned();
    (first_chat, second_chat)
}

async fn read_chat(facade: &FacadeServer, http: &reqwest::Client, id: &str) -> Value {
    http.get(facade.server.http_url(&format!("/api/chats/{id}")))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap()
}

async fn check_reopen(
    facade: &FacadeServer,
    project_id: &str,
    brochures: &str,
    third: &str,
    second_chat: &str,
) {
    let (mut other, _) = connect(facade, json!({})).await;
    let wrong_cwd = request(
        &mut other,
        1,
        "session/resume",
        json!({ "sessionId": second_chat, "cwd": third }),
    )
    .await;
    assert_eq!(wrong_cwd["error"]["code"], json!(-32602));

    let resumed = request(
        &mut other,
        2,
        "session/resume",
        json!({ "sessionId": second_chat, "cwd": brochures }),
    )
    .await;
    assert!(resumed.get("result").is_some(), "{resumed}");

    let listed = request(&mut other, 3, "session/list", json!({ "cwd": brochures })).await;
    let ids: BTreeSet<String> = listed["result"]["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s["sessionId"].as_str().unwrap().to_owned())
        .collect();
    assert_eq!(ids, BTreeSet::from([second_chat.to_owned()]));
    assert_eq!(listed["result"]["sessions"][0]["cwd"], json!(brochures));
    let unlinked = request(
        &mut other,
        4,
        "session/new",
        json!({
            "cwd": brochures,
            "mcpServers": [],
            "_meta": { "_mainframe.dev": { "projectId": project_id } },
        }),
    )
    .await;
    assert_eq!(unlinked["error"]["code"], json!(-32602));
}

#[tokio::test]
async fn session_new_selects_any_linked_folder_and_keeps_it_on_reopen_after_unlink() {
    let facade = mock_server().await;
    let http = reqwest::Client::new();
    let (website_dir, brochures_dir, third_dir) = (
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
    );
    let (website, brochures, third) = (
        dir_string(&website_dir),
        dir_string(&brochures_dir),
        dir_string(&third_dir),
    );
    std::fs::write(website_dir.path().join("brief.md"), "website").unwrap();
    std::fs::write(brochures_dir.path().join("brief.md"), "brochures").unwrap();
    let project_id = create_named_project(&http, &facade, &[&website, &brochures]).await;

    let (first_chat, second_chat) =
        select_folders(&facade, &project_id, &website, &brochures).await;
    let record = read_chat(&facade, &http, &second_chat).await;
    assert_eq!(record["data"]["boundProjectPath"], json!(brochures));
    let first_record = read_chat(&facade, &http, &first_chat).await;
    assert_eq!(first_record["data"]["boundProjectPath"], json!(website));

    let put_url = facade
        .server
        .http_url(&format!("/api/projects/{project_id}/folders"));
    let put_resp = http
        .put(&put_url)
        .json(&json!({ "folders": [third], "expectedFolders": [website, brochures] }))
        .send()
        .await
        .unwrap();
    assert!(put_resp.status().is_success());

    check_reopen(&facade, &project_id, &brochures, &third, &second_chat).await;
    let content: Value = http
        .get(facade.server.http_url(&format!(
            "/api/projects/{project_id}/files?path=brief.md&chatId={second_chat}"
        )))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(content["data"]["content"], json!("brochures"));
}

async fn managed_path(facade: &FacadeServer, pid: String) -> String {
    facade
        .server
        .ctx
        .core
        .db
        .call(move |db| db.projects.managed_path(&pid))
        .await
        .unwrap()
        .expect("managed path")
}

#[tokio::test]
async fn session_new_refuses_unlinked_subpath_traversal_and_managed_dir() {
    let facade = mock_server().await;
    let http = reqwest::Client::new();
    let (website_dir, brochures_dir, elsewhere_dir) = (
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
    );
    let sub = website_dir.path().join("nested");
    std::fs::create_dir_all(&sub).unwrap();
    let (website, brochures, elsewhere) = (
        dir_string(&website_dir),
        dir_string(&brochures_dir),
        dir_string(&elsewhere_dir),
    );
    let project_id = create_named_project(&http, &facade, &[&website, &brochures]).await;
    let managed = managed_path(&facade, project_id.clone()).await;

    let cases = [
        ("an unlinked directory", elsewhere),
        ("a nested subdirectory", sub.to_string_lossy().into_owned()),
        ("a parent traversal", format!("{website}/../brochures")),
        ("the unused managed directory", managed),
    ];
    let (mut ws, _) = connect(&facade, json!({})).await;
    for (id, (label, cwd)) in (1..).zip(cases) {
        let params = json!({
            "cwd": cwd,
            "mcpServers": [],
            "_meta": { "_mainframe.dev": { "projectId": project_id } },
        });
        let reply = request(&mut ws, id, "session/new", params).await;
        assert_eq!(reply["error"]["code"], json!(-32602), "{label}: {reply}");
    }
    let pid = project_id.clone();
    let created = facade
        .server
        .ctx
        .core
        .db
        .call(move |db| db.chats.list(&pid))
        .await
        .unwrap();
    assert!(created.is_empty());
}

#[tokio::test]
async fn session_new_keeps_the_linked_folder_a_worktree_belongs_to() {
    let facade = mock_server().await;
    let http = reqwest::Client::new();
    let (website_dir, brochures_dir, wt_dir) = (
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
        tempfile::tempdir().unwrap(),
    );
    let (website, brochures, wt) = (
        dir_string(&website_dir),
        dir_string(&brochures_dir),
        dir_string(&wt_dir),
    );
    let project_id = create_named_project(&http, &facade, &[&website, &brochures]).await;
    let params = |folder: Option<&str>| {
        let mut meta =
            json!({ "projectId": project_id, "worktreePath": wt, "branchName": "feat/topic" });
        if let Some(folder) = folder {
            meta["boundProjectPath"] = json!(folder);
        }
        json!({ "cwd": wt, "mcpServers": [], "_meta": { "_mainframe.dev": meta } })
    };

    let (mut ws, _) = connect(&facade, json!({})).await;
    let unlinked = request(&mut ws, 1, "session/new", params(Some(wt.as_str()))).await;
    assert_eq!(unlinked["error"]["code"], json!(-32602), "{unlinked}");

    for (id, folder) in [(2, None), (3, Some(brochures.as_str()))] {
        let reply = request(&mut ws, id, "session/new", params(folder)).await;
        let session = reply["result"]["sessionId"].as_str().expect("chat");
        let record = read_chat(&facade, &http, session).await;
        assert_eq!(record["data"]["worktreePath"], json!(wt));
        assert_eq!(record["data"]["boundProjectPath"].as_str(), folder);

        let (mut other, _) = connect(&facade, json!({})).await;
        let resume = json!({ "sessionId": session, "cwd": wt });
        let resumed = request(&mut other, 1, "session/resume", resume).await;
        assert!(resumed.get("result").is_some(), "{resumed}");
    }
}
