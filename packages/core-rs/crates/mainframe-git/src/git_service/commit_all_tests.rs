use std::path::Path;

use crate::git_service::test_support::{git, init_repo, real_service};

async fn write(dir: &Path, path: &str, text: &str) {
    tokio::fs::write(dir.join(path), text).await.unwrap();
}

async fn committed_files(dir: &Path) -> String {
    git(dir, &["show", "--name-only", "--format=", "HEAD"]).await
}

#[tokio::test]
async fn commit_all_leaves_linked_worktrees_out() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["worktree", "add", "-q", "-b", "a", ".worktrees/a b"]).await;
    git(dir, &["worktree", "add", "-q", "-b", "c", ".worktrees/c"]).await;
    let svc = real_service(dir);

    write(dir, "new.ts", "x\n").await;
    write(dir, ".worktrees/notes.md", "y\n").await;
    svc.commit_all("real work").await.unwrap();
    assert_eq!(committed_files(dir).await, ".worktrees/notes.md\nnew.ts");
}

#[tokio::test]
async fn commit_all_works_when_the_worktree_folder_is_ignored() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["worktree", "add", "-q", "-b", "a", ".worktrees/a"]).await;
    write(dir, ".gitignore", ".worktrees/\n").await;

    real_service(dir).commit_all("ignore").await.unwrap();
    assert_eq!(committed_files(dir).await, ".gitignore");
}

#[tokio::test]
async fn commit_all_in_a_linked_worktree_commits_its_own_changes() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["worktree", "add", "-q", "-b", "a", ".worktrees/a"]).await;
    let linked = dir.join(".worktrees/a");
    write(&linked, "new.ts", "x\n").await;

    real_service(&linked).commit_all("work").await.unwrap();
    assert_eq!(committed_files(&linked).await, "new.ts");
}

/// A repository on `main` with a branch `feature` that conflicts in `README.md`.
async fn conflicting_repo(dir: &Path) {
    init_repo(dir).await;
    git(dir, &["checkout", "-qb", "feature"]).await;
    write(dir, "README.md", "feature\n").await;
    git(dir, &["commit", "-qam", "feature"]).await;
    git(dir, &["checkout", "-q", "main"]).await;
    write(dir, "README.md", "main\n").await;
    git(dir, &["commit", "-qam", "main"]).await;
}

#[tokio::test]
async fn commit_all_refuses_unresolved_conflicts_and_names_the_files() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    conflicting_repo(dir).await;
    let svc = real_service(dir);

    svc.merge("feature").await.unwrap();
    let head = git(dir, &["rev-parse", "HEAD"]).await;
    let err = svc.commit_all("merge").await.unwrap_err();
    assert!(err.to_string().contains("README.md"), "{err}");
    assert_eq!(git(dir, &["rev-parse", "HEAD"]).await, head);
    assert_eq!(
        git(dir, &["status", "--porcelain"]).await,
        "UU README.md",
        "the conflict stays unstaged"
    );
    svc.abort().await.unwrap();

    svc.rebase("feature").await.unwrap();
    let err = svc.commit_all("rebase").await.unwrap_err();
    assert!(err.to_string().contains("README.md"), "{err}");
}
