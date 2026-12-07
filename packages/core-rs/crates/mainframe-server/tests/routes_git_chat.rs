//! Route tests for `git_chat.rs` — the worktree-missing (409) / chat-not-found
//! (404) guards and the cross-project guard, on a real DB + real git repos.
//! Chats are created via the db chats repo and their `worktree_path` set through
//! `ChatPatch` (no ChatManager is required — resolution goes through the shared
//! git.rs helpers).
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::git_fixture;
use crate::support;

use mainframe_types::chat_patch::ChatPatch;
use reqwest::StatusCode;
use serde_json::{Value, json};
use support::{TestServer, spawn_test_server};

use support::helpers::init_repo;

async fn create_chat(server: &TestServer, project_id: &str) -> String {
    let pid = project_id.to_string();
    server
        .ctx
        .core
        .db
        .call(move |db| {
            db.chats.create(&mainframe_types::chat::NewChat {
                project_id: pid,
                adapter_id: "claude".to_string(),
                ..Default::default()
            })
        })
        .await
        .unwrap()
        .id
}

async fn set_worktree(server: &TestServer, chat_id: &str, path: &str) {
    let cid = chat_id.to_string();
    let wt = path.to_string();
    server
        .ctx
        .core
        .db
        .call(move |db| {
            db.chats.update(
                &cid,
                &ChatPatch {
                    worktree_path: Some(Some(wt)),
                    ..Default::default()
                },
            )
        })
        .await
        .unwrap();
}

async fn post(server: &TestServer, path: &str, body: Value) -> reqwest::Response {
    reqwest::Client::new()
        .post(server.http_url(path))
        .json(&body)
        .send()
        .await
        .unwrap()
}

// ── chatRoute worktree-missing guard ─────────────────────────────────────────

#[tokio::test]
async fn status_returns_409_when_worktree_missing() {
    if git_fixture::ran_in_git_fixture(module_path!(), "status_returns_409_when_worktree_missing") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let chat = create_chat(&server, &id).await;
    set_worktree(&server, &chat, "/tmp/gone-worktree-xyz-does-not-exist").await;

    let res = post(&server, "/api/git/status", json!({ "chatId": chat })).await;
    assert_eq!(res.status(), StatusCode::CONFLICT);
    assert_eq!(
        res.json::<Value>().await.unwrap(),
        json!({ "success": false, "error": "Worktree missing" })
    );
}

#[tokio::test]
async fn status_returns_404_when_chat_unknown() {
    let server = spawn_test_server(None).await;
    let res = post(
        &server,
        "/api/git/status",
        json!({ "chatId": "does-not-exist" }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        res.json::<Value>().await.unwrap(),
        json!({ "success": false, "error": "Chat not found" })
    );
}

#[tokio::test]
async fn stage_returns_409_when_worktree_missing() {
    if git_fixture::ran_in_git_fixture(module_path!(), "stage_returns_409_when_worktree_missing") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let chat = create_chat(&server, &id).await;
    set_worktree(&server, &chat, "/tmp/gone-worktree-xyz-does-not-exist").await;

    let res = post(
        &server,
        "/api/git/stage",
        json!({ "chatId": chat, "files": ["foo.ts"] }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CONFLICT);
    assert_eq!(
        res.json::<Value>().await.unwrap(),
        json!({ "success": false, "error": "Worktree missing" })
    );
}

#[tokio::test]
async fn commit_returns_409_when_worktree_missing() {
    if git_fixture::ran_in_git_fixture(module_path!(), "commit_returns_409_when_worktree_missing") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let chat = create_chat(&server, &id).await;
    set_worktree(&server, &chat, "/tmp/gone-worktree-xyz-does-not-exist").await;

    let res = post(
        &server,
        "/api/git/commit",
        json!({ "chatId": chat, "message": "fix: thing", "files": [] }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CONFLICT);
    assert_eq!(
        res.json::<Value>().await.unwrap(),
        json!({ "success": false, "error": "Worktree missing" })
    );
}

// ── status success (chat without worktree → project root) ─────────────────────

#[tokio::test]
async fn status_returns_buckets_for_a_chat_on_the_project_root() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "status_returns_buckets_for_a_chat_on_the_project_root",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::write(repo.path().join("untracked.txt"), "x\n").unwrap();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let chat = create_chat(&server, &id).await;

    let res = post(&server, "/api/git/status", json!({ "chatId": chat })).await;
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["success"], true);
    let untracked = body["data"]["untracked"].as_array().unwrap();
    assert!(untracked.iter().any(|f| f == "untracked.txt"));
}

// ── diff-since-main guards ───────────────────────────────────────────────────

#[tokio::test]
async fn diff_since_main_returns_404_for_cross_project_chat() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "diff_since_main_returns_404_for_cross_project_chat",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo1 = init_repo();
    let repo2 = init_repo();
    let proj1 = server.create_project(repo1.path().to_str().unwrap()).await;
    let proj2 = server.create_project(repo2.path().to_str().unwrap()).await;
    let chat = create_chat(&server, &proj2).await; // belongs to proj2

    let res = post(
        &server,
        &format!("/api/projects/{proj1}/git/diff-since-main"),
        json!({ "chatId": chat }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        res.json::<Value>().await.unwrap(),
        json!({ "success": false, "error": "Project not found" })
    );
}

#[tokio::test]
async fn diff_since_main_returns_409_when_worktree_missing() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "diff_since_main_returns_409_when_worktree_missing",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let chat = create_chat(&server, &id).await;
    set_worktree(&server, &chat, "/tmp/gone-worktree-xyz-does-not-exist").await;

    let res = post(
        &server,
        &format!("/api/projects/{id}/git/diff-since-main"),
        json!({ "chatId": chat }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::CONFLICT);
    assert_eq!(
        res.json::<Value>().await.unwrap(),
        json!({ "success": false, "error": "Worktree missing" })
    );
}

#[tokio::test]
async fn diff_since_main_returns_404_when_project_not_found_without_chat() {
    let server = spawn_test_server(None).await;
    let res = post(
        &server,
        "/api/projects/missing/git/diff-since-main",
        json!({}),
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(
        res.json::<Value>().await.unwrap(),
        json!({ "success": false, "error": "Project not found" })
    );
}

#[tokio::test]
async fn branch_comparison_rejects_files_over_its_combined_budget() {
    let name = "branch_comparison_rejects_files_over_its_combined_budget";
    if git_fixture::ran_in_git_fixture(module_path!(), name) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    for i in 0..9 {
        std::fs::File::create(repo.path().join(format!("{i}.txt")))
            .unwrap()
            .set_len(2 * 1024 * 1024)
            .unwrap();
    }
    support::helpers::run_git(repo.path(), &["add", "."]);
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let response = post(
        &server,
        &format!("/api/projects/{id}/git/diff-since-main"),
        json!({}),
    )
    .await;
    assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
}
