//! Additional linked input folders on `session/new`: validated on this worker,
//! conveyed to the provider each turn and rechecked before every send (#636).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use std::sync::Arc;

use serde_json::{Value, json};
use support::facade::{FacadeServer, connect, request, spawn_facade_server};
use support::tool_timing_adapter::ToolTimingAdapter;

fn dir_string(dir: &tempfile::TempDir) -> String {
    dir.path().to_string_lossy().into_owned()
}

async fn named_project(facade: &FacadeServer, folders: &[&str]) -> String {
    let body: Value = reqwest::Client::new()
        .post(facade.server.http_url("/api/projects/named"))
        .json(&json!({ "name": "Northwind", "folders": folders }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    body["data"]["id"].as_str().unwrap().to_owned()
}

fn new_session(cwd: &str, meta: Value) -> Value {
    json!({ "cwd": cwd, "mcpServers": [], "_meta": { "_mainframe.dev": meta } })
}

async fn get(facade: &FacadeServer, path: &str) -> Value {
    reqwest::get(facade.server.http_url(path))
        .await
        .unwrap()
        .json()
        .await
        .unwrap()
}

async fn assert_move_refused(facade: &FacadeServer, chat: &str) {
    let moved = reqwest::Client::new()
        .post(
            facade
                .server
                .http_url(&format!("/api/chats/{chat}/move/review")),
        )
        .json(&json!({ "objectFormat": "sha1", "tips": [] }))
        .send()
        .await
        .unwrap();
    assert_eq!(moved.status(), reqwest::StatusCode::CONFLICT);
    let refusal = moved.text().await.unwrap();
    assert!(
        refusal.contains("additional folders cannot move"),
        "{refusal}"
    );
}

#[tokio::test]
async fn inputs_reach_the_provider_and_a_missing_one_refuses_the_send_and_the_move() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    let facade = spawn_facade_server(adapter.clone()).await;
    let (site_dir, briefs_dir) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let (site, briefs) = (dir_string(&site_dir), dir_string(&briefs_dir));
    let pid = named_project(&facade, &[&site, &briefs]).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let meta = json!({ "projectId": pid, "inputFolders": [format!("{briefs}/")] });
    let created = request(&mut ws, 1, "session/new", new_session(&site, meta)).await;
    let chat = created["result"]["sessionId"]
        .as_str()
        .expect("created")
        .to_owned();

    let record = get(&facade, &format!("/api/chats/{chat}")).await;
    assert_eq!(record["data"]["boundProjectPath"], json!(site));
    assert_eq!(record["data"]["inputFolders"], json!([briefs]));
    assert_eq!(record["data"]["lastWrittenAt"], json!(null));
    assert_move_refused(&facade, &chat).await;

    let prompt = json!({ "sessionId": chat, "prompt": [{ "type": "text", "text": "build both" }] });
    let reply = request(&mut ws, 2, "session/prompt", prompt.clone()).await;
    assert!(reply.get("result").is_some(), "{reply}");
    let record = get(&facade, &format!("/api/chats/{chat}")).await;
    let wrote_at = record["data"]["lastWrittenAt"].clone();
    assert!(wrote_at.is_string(), "{record}");
    let sent = adapter.sent()[0].0.clone();
    assert!(sent.starts_with("<mainframe-session-folders>"), "{sent}");
    assert!(
        sent.contains(&format!("working folder is {site}")),
        "{sent}"
    );
    assert!(sent.contains(&format!("- {briefs}\n")), "{sent}");
    assert!(sent.ends_with("build both"), "{sent}");

    drop(briefs_dir);
    let refused = request(&mut ws, 3, "session/prompt", prompt).await;
    let message = refused["error"]["message"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    assert!(
        message.contains(&briefs) && message.contains("missing"),
        "{refused}"
    );
    assert_eq!(adapter.sent().len(), 1, "no turn reaches the provider");
    let record = get(&facade, &format!("/api/chats/{chat}")).await;
    assert_eq!(record["data"]["missingInputFolders"], json!([briefs]));
    assert_eq!(record["data"]["lastWrittenAt"], wrote_at);
}

#[tokio::test]
async fn a_worktree_session_keeps_its_inputs_and_tells_the_provider_where_it_works() {
    let adapter = Arc::new(ToolTimingAdapter::default());
    let facade = spawn_facade_server(adapter.clone()).await;
    let dirs: Vec<_> = (0..3).map(|_| tempfile::tempdir().unwrap()).collect();
    let [site, briefs, tree] = [0, 1, 2].map(|i| dir_string(&dirs[i]));
    std::fs::write(dirs[2].path().join(".git"), "gitdir: elsewhere").unwrap();
    let pid = named_project(&facade, &[&site, &briefs]).await;
    let (mut ws, _) = connect(&facade, json!({})).await;
    let meta = json!({
        "projectId": pid, "worktreePath": tree, "branchName": "discounts",
        "boundProjectPath": site, "inputFolders": [briefs],
    });
    let created = request(&mut ws, 1, "session/new", new_session(&tree, meta)).await;
    let chat = created["result"]["sessionId"].as_str().expect("created");
    let record = get(&facade, &format!("/api/chats/{chat}")).await;
    assert_eq!(record["data"]["worktreePath"], json!(tree));
    assert_eq!(record["data"]["inputFolders"], json!([briefs]));

    let prompt = json!({ "sessionId": chat, "prompt": [{ "type": "text", "text": "go" }] });
    request(&mut ws, 2, "session/prompt", prompt).await;
    let sent = adapter.sent()[0].0.clone();
    assert!(
        sent.contains(&format!("working folder is {tree};")),
        "{sent}"
    );
}

#[tokio::test]
async fn session_new_refuses_inputs_that_are_not_distinct_present_linked_folders() {
    let facade = spawn_facade_server(Arc::new(ToolTimingAdapter::default())).await;
    let dirs: Vec<_> = (0..4).map(|_| tempfile::tempdir().unwrap()).collect();
    let [site, briefs, gone, elsewhere] = [0, 1, 2, 3].map(|i| dir_string(&dirs[i]));
    let pid = named_project(&facade, &[&site, &briefs, &gone]).await;
    std::fs::remove_dir(&gone).unwrap();
    let wt = json!({ "projectId": pid, "worktreePath": site, "branchName": "b", "inputFolders": [briefs] });
    let cases = [
        (
            "an unlinked folder",
            json!({ "projectId": pid, "inputFolders": [elsewhere] }),
        ),
        (
            "a similarly named folder",
            json!({ "projectId": pid, "inputFolders": [format!("{briefs}-copy")] }),
        ),
        (
            "the working folder again",
            json!({ "projectId": pid, "inputFolders": [site] }),
        ),
        (
            "a repeated input",
            json!({ "projectId": pid, "inputFolders": [briefs, briefs] }),
        ),
        (
            "a linked folder missing on this worker",
            json!({ "projectId": pid, "inputFolders": [gone] }),
        ),
        ("no named project", json!({ "inputFolders": [briefs] })),
        ("a worktree of no named folder", wt),
    ];
    let (mut ws, _) = connect(&facade, json!({})).await;
    for (id, (label, meta)) in (1..).zip(cases) {
        let reply = request(&mut ws, id, "session/new", new_session(&site, meta)).await;
        assert_eq!(reply["error"]["code"], json!(-32602), "{label}: {reply}");
    }
    let listed = facade
        .server
        .ctx
        .core
        .db
        .call(move |db| db.chats.list(&pid))
        .await
        .unwrap();
    assert!(listed.is_empty(), "nothing launches on a refusal");
}
