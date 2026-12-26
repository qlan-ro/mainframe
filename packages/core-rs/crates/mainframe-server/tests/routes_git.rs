//! Route tests for `git.rs` — the 5 read endpoints, including the working-stat
//! assertions and the git-read soft-error envelopes (status/branch fall back to
//! `success:true` on a non-git dir). Real git repos, real DB project rows, no
//! mocks.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::git_fixture;
use crate::support;

use reqwest::StatusCode;
use support::spawn_test_server;

use support::helpers::run_git;

use support::helpers::init_repo;

use support::helpers::get_json;

// ── working-stat ─────────────────────────────────────────────────────────────

#[tokio::test]
async fn working_stat_returns_404_when_project_not_found() {
    let server = spawn_test_server(None).await;
    let (status, body) = get_json(&server, "/api/projects/nope/git/working-stat").await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["success"], false);
}

#[tokio::test]
async fn working_stat_returns_stat_data() {
    if git_fixture::ran_in_git_fixture(module_path!(), "working_stat_returns_stat_data") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::write(repo.path().join("README.md"), "hello\nworld\nmore\n").unwrap();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/working-stat")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["success"], true);
    assert!(body["data"]["totalAdditions"].as_i64().unwrap() >= 2);
    assert_eq!(body["data"]["files"][0]["path"], "README.md");
}

// ── status ───────────────────────────────────────────────────────────────────

#[tokio::test]
async fn status_returns_changed_files() {
    if git_fixture::ran_in_git_fixture(module_path!(), "status_returns_changed_files") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::write(repo.path().join("README.md"), "changed\n").unwrap();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/status")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["success"], true);
    let files = body["data"]["files"].as_array().unwrap();
    assert!(files.iter().any(|f| f["path"] == "README.md"));
}

#[tokio::test]
async fn status_lists_new_files_inside_an_untracked_directory() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "status_lists_new_files_inside_an_untracked_directory",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::create_dir_all(repo.path().join("src/new")).unwrap();
    std::fs::write(repo.path().join("src/new/a.ts"), "a\n").unwrap();
    std::fs::write(repo.path().join("src/new/b.ts"), "b\n").unwrap();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (_, body) = get_json(&server, &format!("/api/projects/{id}/git/status")).await;
    let mut paths: Vec<&str> = body["data"]["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["path"].as_str().unwrap())
        .collect();
    paths.sort_unstable();
    assert_eq!(paths, ["src/new/a.ts", "src/new/b.ts"]);
}

#[tokio::test]
async fn status_lists_a_rename_in_the_working_tree_as_one_entry() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "status_lists_a_rename_in_the_working_tree_as_one_entry",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::write(repo.path().join("tracked.txt"), "one\n").unwrap();
    run_git(repo.path(), &["add", "-A"]);
    run_git(repo.path(), &["commit", "-qm", "tracked"]);
    std::fs::write(repo.path().join("tracked.txt"), "two\n").unwrap();
    std::fs::rename(repo.path().join("README.md"), repo.path().join("intro.md")).unwrap();
    run_git(repo.path(), &["add", "-N", "intro.md"]);
    let id = server.create_project(repo.path().to_str().unwrap()).await;

    let (_, body) = get_json(&server, &format!("/api/projects/{id}/git/status")).await;
    let files = &body["data"]["files"];
    assert_eq!(
        *files,
        serde_json::json!([
            { "status": "R", "path": "intro.md", "oldPath": "README.md", "version": files[0]["version"] },
            { "status": "M", "path": "tracked.txt", "version": files[1]["version"] },
        ])
    );
}

#[tokio::test]
async fn status_soft_errors_for_a_non_git_directory() {
    if git_fixture::ran_in_git_fixture(module_path!(), "status_soft_errors_for_a_non_git_directory")
    {
        return;
    }
    let server = spawn_test_server(None).await;
    let plain = tempfile::tempdir().unwrap();
    let id = server.create_project(plain.path().to_str().unwrap()).await;
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/status")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        serde_json::json!({ "success": true, "data": { "files": [], "error": "Not a git repository" } })
    );
}

// ── branch ───────────────────────────────────────────────────────────────────

#[tokio::test]
async fn branch_returns_current_branch() {
    if git_fixture::ran_in_git_fixture(module_path!(), "branch_returns_current_branch") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/branch")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        serde_json::json!({ "success": true, "data": { "branch": "main" } })
    );
}

#[tokio::test]
async fn branch_soft_errors_to_null_for_a_non_git_directory() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "branch_soft_errors_to_null_for_a_non_git_directory",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let plain = tempfile::tempdir().unwrap();
    let id = server.create_project(plain.path().to_str().unwrap()).await;
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/branch")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        body,
        serde_json::json!({ "success": true, "data": { "branch": null } })
    );
}

// ── branch-diffs ─────────────────────────────────────────────────────────────

#[tokio::test]
async fn branch_diffs_lists_committed_changes_vs_base() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "branch_diffs_lists_committed_changes_vs_base",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    run_git(repo.path(), &["checkout", "-b", "feature"]);
    std::fs::write(repo.path().join("feature.txt"), "x\n").unwrap();
    run_git(repo.path(), &["add", "-A"]);
    run_git(repo.path(), &["commit", "-m", "add feature"]);
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (status, body) = get_json(&server, &format!("/api/projects/{id}/git/branch-diffs")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["success"], true);
    assert_eq!(body["data"]["branch"], "feature");
    assert_eq!(body["data"]["baseBranch"], "main");
    let files = body["data"]["files"].as_array().unwrap();
    assert!(files.iter().any(|f| f["path"] == "feature.txt"));
}

// ── diff ─────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn diff_returns_original_and_modified_for_a_changed_file() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "diff_returns_original_and_modified_for_a_changed_file",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::write(repo.path().join("README.md"), "hello\nchanged\n").unwrap();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (status, body) = get_json(
        &server,
        &format!("/api/projects/{id}/git/diff?file=README.md"),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["success"], true);
    assert_eq!(body["data"]["source"], "git");
    assert_eq!(body["data"]["original"], "hello\n");
    assert_eq!(body["data"]["modified"], "hello\nchanged\n");
    assert!(body["data"]["diff"].as_str().unwrap().contains("README.md"));
}

#[tokio::test]
async fn diff_returns_403_for_a_path_outside_the_project() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "diff_returns_403_for_a_path_outside_the_project",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo(); // ghost.txt does not exist → resolve_and_validate_path → None → 403
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (status, body) = get_json(
        &server,
        &format!("/api/projects/{id}/git/diff?file=ghost.txt"),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(
        body,
        serde_json::json!({ "success": false, "error": "Path outside project" })
    );
}

#[tokio::test]
async fn diff_rejects_a_non_git_source() {
    if git_fixture::ran_in_git_fixture(module_path!(), "diff_rejects_a_non_git_source") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let (status, body) =
        get_json(&server, &format!("/api/projects/{id}/git/diff?source=svn")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert_eq!(body["success"], false);
}

#[tokio::test]
async fn diff_rejects_invalid_bases() {
    if git_fixture::ran_in_git_fixture(module_path!(), "diff_rejects_invalid_bases") {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    for base in ["--unknown-option", "", "missing-commit"] {
        let path = format!("/api/projects/{id}/git/diff?base={base}");
        let (status, _) = get_json(&server, &path).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
async fn diff_rejects_working_files_above_the_text_limit() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "diff_rejects_working_files_above_the_text_limit",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::File::create(repo.path().join("README.md"))
        .unwrap()
        .set_len(2 * 1024 * 1024 + 1)
        .unwrap();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    let path = format!("/api/projects/{id}/git/diff?file=README.md");
    let (status, _) = get_json(&server, &path).await;
    assert_eq!(status, StatusCode::PAYLOAD_TOO_LARGE);
}
