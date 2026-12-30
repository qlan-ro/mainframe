//! `POST /api/projects/{id}/git/undo-commit`.

use crate::git_fixture;
use crate::routes_git_commit::{post, status, write};
use crate::support::helpers::init_repo;
use crate::support::{TestServer, spawn_test_server};

use std::path::Path;

use reqwest::StatusCode;
use serde_json::{Value, json};

fn git(repo: &Path, args: &[&str]) -> String {
    let out = std::process::Command::new("git")
        .args(args)
        .current_dir(repo)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?}: {out:?}");
    String::from_utf8(out.stdout).unwrap().trim().to_owned()
}

async fn undo(server: &TestServer, id: &str, commit: &str) -> StatusCode {
    let path = format!("/api/projects/{id}/git/undo-commit");
    post(server, &path, json!({ "commit": commit }))
        .await
        .status()
}

#[tokio::test]
async fn an_undone_commit_leaves_its_files_staged() {
    if git_fixture::ran_in_git_fixture(module_path!(), "an_undone_commit_leaves_its_files_staged") {
        return;
    }
    let server = spawn_test_server(None).await;
    let dir = init_repo();
    let repo = dir.path();
    let id = server.create_project(repo.to_str().unwrap()).await;
    let root = git(repo, &["rev-parse", "HEAD"]);
    write(repo, "new.txt", "mine\n");
    let tree_state = status(&server, &id).await["treeState"].clone();
    let path = format!("/api/projects/{id}/git/commit");
    let made = post(
        &server,
        &path,
        json!({ "message": "add", "treeState": tree_state }),
    )
    .await;
    let made: Value = made.json().await.unwrap();
    assert_eq!(made["data"]["canUndo"], true);
    let commit = made["data"]["commit"].as_str().unwrap();

    write(repo, "later.txt", "later\n");
    assert_eq!(undo(&server, &id, commit).await, StatusCode::OK);
    assert_eq!(git(repo, &["rev-parse", "HEAD"]), root);
    assert_eq!(
        git(repo, &["status", "--porcelain"]),
        "A  new.txt\n?? later.txt"
    );
    assert_eq!(undo(&server, &id, commit).await, StatusCode::CONFLICT);
    assert_eq!(undo(&server, &id, "HEAD").await, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn a_pushed_or_merge_commit_stays_and_a_first_one_empties_its_branch() {
    if git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_pushed_or_merge_commit_stays_and_a_first_one_empties_its_branch",
    ) {
        return;
    }
    let server = spawn_test_server(None).await;
    let dir = init_repo();
    let repo = dir.path();
    let id = server.create_project(repo.to_str().unwrap()).await;
    let root = git(repo, &["rev-parse", "HEAD"]);

    git(repo, &["commit", "-qm", "pushed", "--allow-empty"]);
    let pushed = git(repo, &["rev-parse", "HEAD"]);
    git(repo, &["update-ref", "refs/remotes/origin/main", "HEAD"]);
    assert_eq!(undo(&server, &id, &pushed).await, StatusCode::CONFLICT);
    git(repo, &["update-ref", "-d", "refs/remotes/origin/main"]);

    git(repo, &["checkout", "-qb", "side", &root]);
    git(repo, &["merge", "-q", "--no-ff", "-m", "merge", &pushed]);
    let merge = git(repo, &["rev-parse", "HEAD"]);
    assert_eq!(undo(&server, &id, &merge).await, StatusCode::CONFLICT);
    assert_eq!(git(repo, &["rev-parse", "HEAD"]), merge);

    git(repo, &["checkout", "-q", "--detach", &root]);
    assert_eq!(undo(&server, &id, &root).await, StatusCode::CONFLICT);
    assert_eq!(git(repo, &["rev-parse", "HEAD"]), root);
    git(repo, &["checkout", "-qb", "first"]);
    assert_eq!(undo(&server, &id, &root).await, StatusCode::OK);
    git(repo, &["cat-file", "-e", &pushed]);
    assert_eq!(git(repo, &["branch", "--list", "first"]), "");
    assert_eq!(git(repo, &["symbolic-ref", "HEAD"]), "refs/heads/first");
}
