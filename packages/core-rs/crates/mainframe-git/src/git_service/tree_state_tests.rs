use std::path::Path;

use crate::git_service::GitServiceError;
use crate::git_service::test_support::{
    commit_listed, git, init_repo, real_service, repo_with_submodule, sh,
};

/// Reads the tree state, runs `change`, and expects a commit made with that
/// state to be refused without touching HEAD or the index.
async fn assert_refused_after(dir: &Path, change: &str) {
    let svc = real_service(dir);
    let listed = svc.working_tree().await.unwrap().tree_state;
    sh(dir, change).await;
    let before = git(dir, &["for-each-ref"]).await;

    let err = svc.commit_all("work", &listed).await.unwrap_err();

    assert!(
        matches!(err, GitServiceError::TreeChanged),
        "{change}: {err}"
    );
    assert_eq!(git(dir, &["for-each-ref"]).await, before, "{change}");
    assert_eq!(
        git(dir, &["diff", "--cached", "--name-only"]).await,
        "",
        "{change}"
    );
}

#[tokio::test]
async fn a_commit_is_refused_when_anything_it_would_take_changed() {
    for change in [
        "echo x > written-later.ts",
        "echo two > new.ts",
        "echo two > README.md",
        "touch -r new.ts .git/time; echo two > new.ts; touch -r .git/time new.ts",
        "chmod +x README.md",
        "rm new.ts",
        "git commit -q --allow-empty -m elsewhere",
        "git checkout -q -b other",
    ] {
        let tmp = tempfile::tempdir().unwrap();
        init_repo(tmp.path()).await;
        sh(tmp.path(), "echo one > README.md; echo one > new.ts").await;
        assert_refused_after(tmp.path(), change).await;
    }
}

#[tokio::test]
async fn a_submodule_counts_by_its_checked_out_commit() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = repo_with_submodule(tmp.path()).await;
    sh(&dir, "git -C lib commit -q --allow-empty -m one").await;
    assert_refused_after(&dir, "git -C lib commit -q --allow-empty -m two").await;

    let svc = real_service(&dir);
    let listed = svc.working_tree().await.unwrap().tree_state;
    sh(&dir, "touch lib").await;
    svc.commit_all("move lib", &listed).await.unwrap();
    assert_eq!(
        git(&dir, &["rev-parse", "HEAD:lib"]).await,
        git(&dir.join("lib"), &["rev-parse", "HEAD"]).await
    );
}

#[tokio::test]
async fn the_first_commit_goes_to_the_branch_that_was_listed() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    sh(
        dir,
        "git checkout -q --orphan fresh; git rm -q --cached README.md",
    )
    .await;
    assert_refused_after(dir, "git symbolic-ref HEAD refs/heads/other").await;

    let sha = commit_listed(&real_service(dir), "first").await.unwrap();
    assert_eq!(git(dir, &["rev-parse", "other"]).await, sha);
}
