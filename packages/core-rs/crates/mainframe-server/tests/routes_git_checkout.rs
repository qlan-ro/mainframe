//! Route tests for `GET /api/projects/:id/git/checkout` and non-repo
//! `working-stat` behavior.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use reqwest::StatusCode;

use crate::git_fixture;
use crate::support::helpers::{get_json, init_repo, run_git};
use crate::support::spawn_test_server;

#[tokio::test]
async fn working_stat_returns_empty_for_non_git_directory() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "working_stat_returns_empty_for_non_git_directory",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let plain = tempfile::tempdir().unwrap();
    let id = server.create_project(plain.path().to_str().unwrap()).await;
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/working-stat")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        serde_json::json!({
            "success": true,
            "data": { "files": [], "totalAdditions": 0, "totalDeletions": 0 }
        })
    );
}

#[tokio::test]
async fn working_stat_preserves_error_for_inaccessible_directory() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "working_stat_preserves_error_for_inaccessible_directory",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    let id = server.create_project(dir.path().to_str().unwrap()).await;
    drop(dir);
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/working-stat")).await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(body["success"], false);
}

#[tokio::test]
async fn checkout_reads_exact_commit_and_validated_worktree() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "checkout_reads_exact_commit_and_validated_worktree",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let wt_parent = tempfile::tempdir().unwrap();
    let wt_path = wt_parent.path().join("wt-feat");
    run_git(
        repo.path(),
        &["worktree", "add", "-b", "feat/x", wt_path.to_str().unwrap()],
    );
    std::fs::write(wt_path.join("feat.txt"), "branch work\n").unwrap();
    run_git(&wt_path, &["add", "-A"]);
    run_git(&wt_path, &["commit", "-m", "feat commit"]);
    std::fs::write(wt_path.join("untracked.txt"), "draft\n").unwrap();

    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (status, root_body) = get_json(&server, &format!("/api/projects/{id}/git/checkout")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(root_body["data"]["isGitRepo"], true);
    assert_eq!(root_body["data"]["branch"], "main");
    assert_eq!(root_body["data"]["uncommitted"], 0);
    let root_sha = root_body["data"]["commit"].as_str().unwrap();
    assert_eq!(root_sha.len(), 40);

    let wt_url = reqwest::Url::parse_with_params(
        &server.http_url(&format!("/api/projects/{id}/git/checkout")),
        &[("worktreePath", wt_path.to_str().unwrap())],
    )
    .unwrap();
    let wt_res = reqwest::get(wt_url).await.unwrap();
    let wt_status = wt_res.status();
    let wt_body: serde_json::Value = wt_res.json().await.unwrap();
    assert_eq!(wt_status, StatusCode::OK);
    assert_eq!(wt_body["data"]["branch"], "feat/x");
    assert_eq!(wt_body["data"]["uncommitted"], 1);
    assert_ne!(wt_body["data"]["commit"].as_str().unwrap(), root_sha);

    let outside = tempfile::tempdir().unwrap();
    let bad_url = reqwest::Url::parse_with_params(
        &server.http_url(&format!("/api/projects/{id}/git/checkout")),
        &[("worktreePath", outside.path().to_str().unwrap())],
    )
    .unwrap();
    let bad_res = reqwest::get(bad_url).await.unwrap();
    let bad_status = bad_res.status();
    let bad_body: serde_json::Value = bad_res.json().await.unwrap();
    assert_eq!(bad_status, StatusCode::BAD_REQUEST);
    assert_eq!(bad_body["success"], false);
}

#[tokio::test]
async fn checkout_reports_non_git_directory() {
    if git_fixture::ran_in_git_fixture(module_path!(), "checkout_reports_non_git_directory") {
        return;
    }
    let server = spawn_test_server(None).await;
    let plain = tempfile::tempdir().unwrap();
    let id = server.create_project(plain.path().to_str().unwrap()).await;
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/checkout")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        serde_json::json!({
            "success": true,
            "data": {
                "isGitRepo": false,
                "branch": null,
                "commit": null,
                "ahead": 0,
                "behind": 0,
                "uncommitted": 0
            }
        })
    );
}
