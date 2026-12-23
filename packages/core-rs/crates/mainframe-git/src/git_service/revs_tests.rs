use std::path::Path;

use crate::git_service::test_support::{git, init_repo, origin_and_clone, real_service};

#[tokio::test]
async fn last_commit_before_picks_the_newest_commit_older_than_the_date() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let first = git(dir, &["rev-parse", "HEAD"]).await;
    let svc = real_service(dir);

    assert_eq!(
        svc.last_commit_before("2099-01-01T00:00:00.000Z")
            .await
            .unwrap(),
        Some(first)
    );
    assert_eq!(
        svc.last_commit_before("2000-01-01T00:00:00Z")
            .await
            .unwrap(),
        None
    );
}

async fn commit(dir: &Path, file: &str) -> String {
    tokio::fs::write(dir.join(file), "x\n").await.unwrap();
    git(dir, &["add", file]).await;
    git(dir, &["commit", "-qm", file]).await;
    git(dir, &["rev-parse", "HEAD"]).await
}

async fn detected(dir: &Path) -> Option<(String, String)> {
    let base = real_service(dir).detect_base_branch().await.unwrap()?;
    Some((base.base_branch, base.merge_base))
}

#[tokio::test]
async fn base_branch_ignores_an_outdated_local_main() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone) = origin_and_clone(tmp.path()).await;
    let merged = commit(&origin, "someone-else.ts").await;
    git(&clone, &["fetch", "-q"]).await;
    git(
        &clone,
        &["checkout", "-qb", "feat/x", "--no-track", "origin/main"],
    )
    .await;
    commit(&clone, "mine.ts").await;

    assert_eq!(detected(&clone).await, Some(("main".to_string(), merged)));
}

#[tokio::test]
async fn base_branch_uses_a_local_main_ahead_of_origin() {
    let tmp = tempfile::tempdir().unwrap();
    let (_origin, clone) = origin_and_clone(tmp.path()).await;
    let unpushed = commit(&clone, "unpushed.ts").await;
    git(&clone, &["checkout", "-qb", "feat/x"]).await;
    commit(&clone, "mine.ts").await;

    assert_eq!(detected(&clone).await, Some(("main".to_string(), unpushed)));
}

#[tokio::test]
async fn base_branch_follows_the_default_branch_of_origin() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, _) = origin_and_clone(tmp.path()).await;
    git(&origin, &["checkout", "-qb", "release/next"]).await;
    let base = commit(&origin, "next.ts").await;
    let clone = tmp.path().join("other");
    let url = origin.to_string_lossy();
    git(tmp.path(), &["clone", "-q", &url, "other"]).await;
    git(&clone, &["checkout", "-qb", "feat/x"]).await;

    assert_eq!(
        detected(&clone).await,
        Some(("release/next".to_string(), base))
    );
}

/// git leaves `origin/HEAD` and the local `master` behind when origin renames
/// its default branch.
#[tokio::test]
async fn base_branch_ignores_an_origin_head_whose_branch_is_gone() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, _) = origin_and_clone(tmp.path()).await;
    git(&origin, &["branch", "-m", "main", "master"]).await;
    let url = origin.to_string_lossy();
    git(tmp.path(), &["clone", "-q", &url, "other"]).await;
    let clone = tmp.path().join("other");
    git(&clone, &["config", "user.email", "test@test.com"]).await;
    git(&clone, &["config", "user.name", "Test"]).await;
    git(&origin, &["branch", "-m", "master", "main"]).await;
    let base = commit(&origin, "after-rename.ts").await;
    git(&clone, &["fetch", "-q", "--prune"]).await;
    // Newer git versions may update `origin/HEAD` on fetch.
    let head = "refs/remotes/origin/HEAD";
    let gone = "refs/remotes/origin/master";
    git(&clone, &["symbolic-ref", head, gone]).await;
    git(
        &clone,
        &["checkout", "-qb", "feat/x", "--no-track", "origin/main"],
    )
    .await;
    commit(&clone, "mine.ts").await;

    assert_eq!(detected(&clone).await, Some(("main".to_string(), base)));
}

#[tokio::test]
async fn base_branch_without_an_origin_is_the_local_main_or_master() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let base = git(dir, &["rev-parse", "HEAD"]).await;
    git(dir, &["checkout", "-qb", "feat/x"]).await;
    assert_eq!(
        detected(dir).await,
        Some(("main".to_string(), base.clone()))
    );

    git(dir, &["branch", "-m", "main", "master"]).await;
    assert_eq!(detected(dir).await, Some(("master".to_string(), base)));

    git(dir, &["branch", "-D", "master"]).await;
    git(dir, &["config", "init.defaultBranch", "unknown"]).await;
    assert_eq!(detected(dir).await, None);
}

/// `git remote add` followed by a push leaves `origin/HEAD` unset.
#[tokio::test]
async fn base_branch_falls_back_to_the_configured_default_name() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["branch", "-m", "main", "trunk"]).await;
    git(dir, &["config", "init.defaultBranch", "trunk"]).await;
    let base = git(dir, &["rev-parse", "HEAD"]).await;
    git(dir, &["checkout", "-qb", "feat/x"]).await;

    assert_eq!(detected(dir).await, Some(("trunk".to_string(), base)));
}
