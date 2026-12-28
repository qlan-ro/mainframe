//! `GET /api/projects/:id/git/diff` against real git repos.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::git_fixture;
use crate::support;

use reqwest::StatusCode;
use support::helpers::{get_json, init_repo, run_git};
use support::spawn_test_server;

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
async fn diff_of_a_file_gone_from_disk_shows_what_was_committed() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "diff_of_a_file_gone_from_disk_shows_what_was_committed",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let repo = init_repo();
    std::fs::create_dir(repo.path().join("src")).unwrap();
    std::fs::write(repo.path().join("src/a.txt"), "one\n").unwrap();
    run_git(repo.path(), &["add", "."]);
    run_git(repo.path(), &["commit", "-m", "add a file in a folder"]);
    std::fs::remove_file(repo.path().join("README.md")).unwrap();
    std::fs::remove_dir_all(repo.path().join("src")).unwrap();
    let id = server.create_project(repo.path().to_str().unwrap()).await;
    for (file, original) in [
        ("README.md", "hello\n"),
        ("src/a.txt", "one\n"),
        ("never-committed.txt", ""),
    ] {
        let path = format!("/api/projects/{id}/git/diff?file={file}");
        let (status, body) = get_json(&server, &path).await;
        assert_eq!(status, StatusCode::OK, "{file}");
        assert_eq!(body["data"]["original"], original, "{file}");
        assert_eq!(body["data"]["modified"], "", "{file}");
    }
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
    let repo = init_repo();
    let project = repo.path().join("app");
    std::fs::create_dir(&project).unwrap();
    std::os::unix::fs::symlink(repo.path().join("README.md"), project.join("link")).unwrap();
    std::os::unix::fs::symlink(repo.path().join("gone"), project.join("dangling")).unwrap();
    let id = server.create_project(project.to_str().unwrap()).await;
    for file in ["../README.md", "../gone.txt", "link", "dangling"] {
        let path = format!("/api/projects/{id}/git/diff?file={file}");
        let (status, body) = get_json(&server, &path).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{file}");
        assert_eq!(
            body,
            serde_json::json!({ "success": false, "error": "Path outside project" })
        );
    }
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
