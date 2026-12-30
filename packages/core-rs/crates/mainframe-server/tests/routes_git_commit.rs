//! Route tests for the reviewed commit: status hands out a `treeState`, and
//! commit and continue-rebase act only while it still holds. Real git repos.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::git_fixture;
use crate::support;

use std::path::Path;

use reqwest::StatusCode;
use serde_json::{Value, json};
use support::helpers::{get_json, init_repo, run_git};
use support::{TestServer, spawn_test_server};

pub(crate) async fn post(server: &TestServer, path: &str, body: Value) -> reqwest::Response {
    reqwest::Client::new()
        .post(server.http_url(path))
        .json(&body)
        .send()
        .await
        .unwrap()
}

pub(crate) async fn status(server: &TestServer, id: &str) -> Value {
    let (status, body) = get_json(server, &format!("/api/projects/{id}/git/status")).await;
    assert_eq!(status, StatusCode::OK);
    body["data"].clone()
}

/// Posts to `route` with the `treeState` of a fresh status read.
async fn post_listed(server: &TestServer, id: &str, route: &str) -> (StatusCode, Value) {
    let tree_state = status(server, id).await["treeState"].clone();
    let body = json!({ "message": "work", "treeState": tree_state });
    let res = post(server, &format!("/api/projects/{id}/git/{route}"), body).await;
    (res.status(), res.json().await.unwrap())
}

fn refused(error: &str) -> (StatusCode, Value) {
    let body = json!({ "success": false, "error": error });
    (StatusCode::CONFLICT, body)
}

pub(crate) fn write(repo: &Path, file: &str, text: &str) {
    std::fs::write(repo.join(file), text).unwrap();
}

/// `main` and `feature`, checked out, each with its own commit to `README.md`.
fn diverge(repo: &Path) {
    run_git(repo, &["checkout", "-q", "-b", "feature"]);
    write(repo, "README.md", "feature\n");
    run_git(repo, &["commit", "-qam", "feature"]);
    run_git(repo, &["checkout", "-q", "main"]);
    write(repo, "README.md", "main\n");
    run_git(repo, &["commit", "-qam", "main"]);
    run_git(repo, &["checkout", "-q", "feature"]);
}

// ── POST /api/projects/:id/git/commit ────────────────────────────────────────

#[tokio::test]
async fn commit_returns_404_when_project_not_found() {
    let server = spawn_test_server(None).await;
    let res = post(
        &server,
        "/api/projects/nope/git/commit",
        json!({ "message": "feat: something" }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::NOT_FOUND);
    assert_eq!(res.json::<Value>().await.unwrap()["success"], false);
}

#[tokio::test]
async fn commit_returns_400_when_a_field_is_missing_or_empty() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "commit_returns_400_when_a_field_is_missing_or_empty",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    for (route, body) in [
        ("commit", json!({ "message": "", "treeState": "x" })),
        ("commit", json!({ "treeState": "x" })),
        ("commit", json!({ "message": "work" })),
        ("continue-rebase", json!({})),
    ] {
        let res = post(
            &server,
            &format!("/api/projects/{id}/git/{route}"),
            body.clone(),
        )
        .await;
        assert_eq!(res.status(), StatusCode::BAD_REQUEST, "{route} {body}");
    }
}

#[tokio::test]
async fn commit_returns_success_with_commit_hash() {
    if git_fixture::ran_in_git_fixture(module_path!(), "commit_returns_success_with_commit_hash") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::write(repo.path().join("new.txt"), "content\n").unwrap();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let tree_state = status(&server, &id).await["treeState"].clone();
    let res = post(
        &server,
        &format!("/api/projects/{id}/git/commit"),
        json!({ "message": "feat: add something", "treeState": tree_state }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::OK);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["success"], true);
    let commit = body["data"]["commit"].as_str().unwrap();
    assert_eq!(commit.len(), 40, "full 40-char sha: {commit}");
}

#[tokio::test]
async fn commit_returns_500_with_leaked_message_when_nothing_to_commit() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "commit_returns_500_with_leaked_message_when_nothing_to_commit",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo(); // clean tree → commit fails
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let tree_state = status(&server, &id).await["treeState"].clone();
    let res = post(
        &server,
        &format!("/api/projects/{id}/git/commit"),
        json!({ "message": "feat: something", "treeState": tree_state }),
    )
    .await;
    assert_eq!(res.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["success"], false);
    let error = body["error"].as_str().unwrap();
    assert!(!error.is_empty(), "git error message is leaked, not opaque");
    assert_ne!(error, "Internal server error", "message must be leaked");
    assert!(error.contains("commit"), "leaked git failure: {error}");
}

#[tokio::test]
async fn commit_is_refused_when_a_file_was_written_after_the_status() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "commit_is_refused_when_a_file_was_written_after_the_status",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    write(repo.path(), "listed.txt", "mine\n");
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let listed = status(&server, &id).await;
    write(repo.path(), "unlisted.txt", "another session\n");

    let res = post(
        &server,
        &format!("/api/projects/{id}/git/commit"),
        json!({ "message": "work", "treeState": listed["treeState"] }),
    )
    .await;

    assert_eq!(
        (res.status(), res.json().await.unwrap()),
        refused(
            "The files changed after this list was loaded, so nothing was committed. Check the updated list, then try again."
        )
    );
    let files = status(&server, &id).await["files"].clone();
    assert_eq!(
        files,
        json!([
            { "status": "??", "path": "listed.txt", "version": files[0]["version"] },
            { "status": "??", "path": "unlisted.txt", "version": files[1]["version"] },
        ])
    );
    assert_eq!(post_listed(&server, &id, "commit").await.0, StatusCode::OK);
}

#[tokio::test]
async fn status_gives_only_a_rewritten_file_another_version() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "status_gives_only_a_rewritten_file_another_version",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    write(repo.path(), "kept.txt", "one\n");
    write(repo.path(), "rewritten.txt", "one\n");
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let before = status(&server, &id).await["files"].clone();
    write(repo.path(), "rewritten.txt", "two\n");
    let after = status(&server, &id).await["files"].clone();

    assert!(before[0]["version"].is_string(), "{before}");
    assert_eq!(after[0], before[0]);
    assert_eq!(after[1]["path"], "rewritten.txt");
    assert_ne!(after[1]["version"], before[1]["version"]);
}

#[tokio::test]
async fn a_stopped_rebase_is_continued_instead_of_committed() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_stopped_rebase_is_continued_instead_of_committed",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    diverge(repo.path());
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let rebase = format!("/api/projects/{id}/git/rebase");
    post(&server, &rebase, json!({ "branch": "main" })).await;
    let diffs = format!("/api/projects/{id}/git/branch-diffs");
    let stopped = json!({
        "branch": "feature", "baseBranch": null, "mergeBase": null, "files": [],
        "activeOperation": "rebase",
    });
    assert_eq!(get_json(&server, &diffs).await.1["data"], stopped);

    write(repo.path(), "README.md", "both\n");
    run_git(repo.path(), &["add", "README.md"]);
    assert_eq!(status(&server, &id).await["activeOperation"], "rebase");
    assert_eq!(
        post_listed(&server, &id, "commit").await,
        refused("A rebase is in progress. Continue it instead of committing.")
    );
    assert_eq!(
        post_listed(&server, &id, "continue-rebase").await,
        (
            StatusCode::OK,
            json!({ "success": true, "data": { "status": "success" } })
        )
    );

    let after = get_json(&server, &diffs).await.1["data"].clone();
    assert_eq!(after["baseBranch"], "main");
    assert_eq!(
        after["files"],
        json!([{ "status": "M", "path": "README.md" }])
    );
    assert_eq!(after.get("activeOperation"), None);
    assert_eq!(
        post_listed(&server, &id, "continue-rebase").await,
        refused("No rebase is in progress.")
    );
}

/// Every conflict resolved to our side leaves the list empty, yet the merge
/// still has to be concluded.
#[tokio::test]
async fn commit_concludes_a_merge_with_an_empty_status_list() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "commit_concludes_a_merge_with_an_empty_status_list",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    diverge(repo.path());
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let merge = format!("/api/projects/{id}/git/merge");
    post(&server, &merge, json!({ "branch": "main" })).await;
    write(repo.path(), "README.md", "feature\n");
    run_git(repo.path(), &["add", "README.md"]);

    let listed = status(&server, &id).await;
    assert_eq!(listed["files"], json!([]));
    assert_eq!(listed["activeOperation"], "merge");
    let (code, body) = post_listed(&server, &id, "commit").await;
    assert_eq!(code, StatusCode::OK, "{body}");
    run_git(repo.path(), &["rev-parse", "--verify", "HEAD^2"]);
}
