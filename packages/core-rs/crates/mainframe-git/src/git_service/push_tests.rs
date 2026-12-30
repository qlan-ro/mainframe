use std::path::{Path, PathBuf};

use mainframe_types::git::{PullResult, PushResult};

use crate::git_service::test_support::{git, origin_and_clone, real_service};

fn pushed(remote_branch: &str) -> PushResult {
    PushResult::Success {
        branch: "feat/x".to_string(),
        remote: "origin".to_string(),
        remote_branch: remote_branch.to_string(),
    }
}

async fn upstream(dir: &Path, branch: &str) -> String {
    let format = "--format=%(upstream:short)";
    git(
        dir,
        &["for-each-ref", format, &format!("refs/heads/{branch}")],
    )
    .await
}

#[tokio::test]
async fn push_sends_a_branch_created_from_a_remote_branch_to_its_own_name() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone) = origin_and_clone(tmp.path()).await;
    git(&origin, &["checkout", "-q", "--detach"]).await;
    let main = git(&origin, &["rev-parse", "main"]).await;
    let svc = real_service(&clone);

    svc.create_branch("feat/x", Some("origin/main"))
        .await
        .unwrap();
    assert_eq!(upstream(&clone, "feat/x").await, "");
    git(&clone, &["commit", "--allow-empty", "-m", "work"]).await;

    assert_eq!(svc.push(None, None).await.unwrap(), pushed("feat/x"));
    assert_eq!(git(&origin, &["rev-parse", "main"]).await, main);
    assert_eq!(
        git(&origin, &["rev-parse", "feat/x"]).await,
        git(&clone, &["rev-parse", "HEAD"]).await
    );
}

#[tokio::test]
async fn create_branch_tracks_a_remote_branch_of_the_same_name() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone) = origin_and_clone(tmp.path()).await;
    git(&origin, &["branch", "feat/x"]).await;
    git(&clone, &["fetch", "-q"]).await;
    let svc = real_service(&clone);

    svc.create_branch("feat/x", Some("origin/feat/x"))
        .await
        .unwrap();
    assert_eq!(upstream(&clone, "feat/x").await, "origin/feat/x");
}

/// Branches made before Mainframe passed `--no-track` still track the branch
/// they started from.
#[tokio::test]
async fn push_uses_a_differently_named_upstream_only_when_configured() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone) = origin_and_clone(tmp.path()).await;
    git(&origin, &["checkout", "-q", "--detach"]).await;
    git(&clone, &["checkout", "-qb", "feat/x", "origin/main"]).await;
    assert_eq!(upstream(&clone, "feat/x").await, "origin/main");
    let svc = real_service(&clone);

    assert_eq!(svc.push(None, None).await.unwrap(), pushed("feat/x"));

    git(&clone, &["config", "push.default", "upstream"]).await;
    assert_eq!(svc.push(None, None).await.unwrap(), pushed("main"));

    git(&clone, &["config", "push.default", "simple"]).await;
    let refspec = "refs/heads/feat/*:refs/heads/me/*";
    git(&clone, &["config", "remote.origin.push", refspec]).await;
    assert_eq!(svc.push(None, None).await.unwrap(), pushed("me/x"));
}

#[tokio::test]
async fn first_push_sets_the_upstream_so_pull_and_ahead_counts_work() {
    let tmp = tempfile::tempdir().unwrap();
    let (_origin, clone) = origin_and_clone(tmp.path()).await;
    git(&clone, &["checkout", "-qb", "feat/x"]).await;
    let svc = real_service(&clone);

    assert_eq!(svc.push(None, None).await.unwrap(), pushed("feat/x"));

    assert_eq!(upstream(&clone, "feat/x").await, "origin/feat/x");
    assert_eq!(
        svc.pull(None, None, None).await.unwrap(),
        PullResult::UpToDate
    );
    git(&clone, &["commit", "--allow-empty", "-m", "unpushed"]).await;
    let branches = svc.branches().await.unwrap().local;
    let feature = branches.iter().find(|b| b.name == "feat/x").unwrap();
    assert_eq!(feature.ahead, Some(1));
}

#[tokio::test]
async fn push_keeps_an_upstream_the_branch_already_has() {
    let tmp = tempfile::tempdir().unwrap();
    let (_origin, clone) = origin_and_clone(tmp.path()).await;
    let svc = real_service(&clone);

    git(&clone, &["checkout", "-qb", "feat/x", "origin/main"]).await;
    assert_eq!(svc.push(None, None).await.unwrap(), pushed("feat/x"));
    assert_eq!(upstream(&clone, "feat/x").await, "origin/main");

    git(&clone, &["branch", "-q", "--set-upstream-to=main"]).await;
    assert_eq!(svc.push(None, None).await.unwrap(), pushed("feat/x"));
    assert_eq!(upstream(&clone, "feat/x").await, "main");
}

/// `origin_and_clone` plus `<parent>/fork`, a bare repository no remote names,
/// and its URL. The clone has `feat/x` checked out with one commit of its own.
async fn origin_clone_and_fork(parent: &Path) -> (PathBuf, PathBuf, PathBuf, String) {
    let (origin, clone) = origin_and_clone(parent).await;
    git(parent, &["init", "-q", "--bare", "fork"]).await;
    let fork = parent.join("fork");
    let url = format!("file://{}", fork.display());
    git(&clone, &["checkout", "-qb", "feat/x"]).await;
    git(&clone, &["commit", "--allow-empty", "-m", "work"]).await;
    (origin, clone, fork, url)
}

fn pushed_to(remote: &str) -> PushResult {
    PushResult::Success {
        branch: "feat/x".to_string(),
        remote: remote.to_string(),
        remote_branch: "feat/x".to_string(),
    }
}

async fn set(dir: &Path, key: &str, value: &str) {
    git(dir, &["config", key, value]).await;
}

/// Asserts that `feat/x` of `clone` arrived in `target` and in none of `others`.
async fn assert_only_in(clone: &Path, target: &Path, others: &[&Path]) {
    let head = git(clone, &["rev-parse", "HEAD"]).await;
    assert_eq!(git(target, &["rev-parse", "feat/x"]).await, head);
    for other in others {
        assert_eq!(git(other, &["branch", "--list", "feat/x"]).await, "");
    }
}

/// Checking out a pull request by URL leaves no remote and no tracking ref.
#[tokio::test]
async fn push_sends_a_fork_pull_request_to_the_url_it_came_from() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone, fork, url) = origin_clone_and_fork(tmp.path()).await;
    set(&clone, "branch.feat/x.remote", &url).await;
    set(&clone, "branch.feat/x.pushRemote", &url).await;
    set(&clone, "branch.feat/x.merge", "refs/heads/feat/x").await;
    let settings = &["config", "--get-regexp", "^branch"];
    let before = git(&clone, settings).await;

    let result = real_service(&clone).push(None, None).await.unwrap();

    assert_eq!(result, pushed_to(&url));
    assert_only_in(&clone, &fork, &[&origin]).await;
    assert_eq!(git(&clone, settings).await, before);
}

#[tokio::test]
async fn push_sends_a_new_branch_to_the_default_push_remote() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone, fork, url) = origin_clone_and_fork(tmp.path()).await;
    git(&clone, &["remote", "add", "fork", &url]).await;
    set(&clone, "remote.pushDefault", "fork").await;

    let result = real_service(&clone).push(None, None).await.unwrap();

    assert_eq!(result, pushed_to("fork"));
    assert_only_in(&clone, &fork, &[&origin]).await;
    assert_eq!(upstream(&clone, "feat/x").await, "fork/feat/x");
}

#[tokio::test]
async fn push_prefers_the_push_remote_of_the_branch() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone, fork, url) = origin_clone_and_fork(tmp.path()).await;
    git(&clone, &["remote", "add", "fork", &url]).await;
    set(&clone, "branch.feat/x.pushRemote", "fork").await;
    set(&clone, "branch.feat/x.remote", "origin").await;
    set(&clone, "remote.pushDefault", "origin").await;

    let result = real_service(&clone).push(None, None).await.unwrap();

    assert_eq!(result, pushed_to("fork"));
    assert_only_in(&clone, &fork, &[&origin]).await;
}

#[tokio::test]
async fn push_prefers_the_default_push_remote_to_the_tracked_one() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone, fork, url) = origin_clone_and_fork(tmp.path()).await;
    git(&clone, &["remote", "add", "fork", &url]).await;
    git(&clone, &["branch", "-q", "-u", "origin/main"]).await;
    set(&clone, "remote.pushDefault", "fork").await;

    let result = real_service(&clone).push(None, None).await.unwrap();

    assert_eq!(result, pushed_to("fork"));
    assert_only_in(&clone, &fork, &[&origin]).await;
    assert_eq!(upstream(&clone, "feat/x").await, "origin/main");
}

/// The remote branch was deleted, or never fetched.
#[tokio::test]
async fn push_uses_the_configured_remote_without_a_tracking_ref() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone, fork, url) = origin_clone_and_fork(tmp.path()).await;
    git(&clone, &["remote", "add", "fork", &url]).await;
    set(&clone, "branch.feat/x.remote", "fork").await;
    set(&clone, "branch.feat/x.merge", "refs/heads/other").await;

    let result = real_service(&clone).push(None, None).await.unwrap();

    assert_eq!(result, pushed_to("fork"));
    assert_only_in(&clone, &fork, &[&origin]).await;
    let merge = &["config", "branch.feat/x.merge"];
    assert_eq!(git(&clone, merge).await, "refs/heads/other");
}

#[tokio::test]
async fn push_to_an_explicit_remote_overrides_the_settings() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone, fork, url) = origin_clone_and_fork(tmp.path()).await;
    set(&clone, "branch.feat/x.pushRemote", "origin").await;
    set(&clone, "remote.pushDefault", "origin").await;

    let result = real_service(&clone).push(None, Some(&url)).await.unwrap();

    assert_eq!(result, pushed_to(&url));
    assert_only_in(&clone, &fork, &[&origin]).await;
}

#[tokio::test]
async fn push_never_reads_a_remote_as_an_option() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone, _fork, _url) = origin_clone_and_fork(tmp.path()).await;
    let marker = tmp.path().join("injected");
    let option = format!("--receive-pack=touch {};", marker.display());
    let svc = real_service(&clone);

    svc.push(None, Some(&option)).await.unwrap_err();
    set(&clone, "branch.feat/x.pushRemote", &option).await;
    svc.push(None, None).await.unwrap_err();
    // Read as an option, this one would push to `origin` and succeed.
    svc.push(None, Some("--quiet")).await.unwrap_err();

    assert!(!marker.exists());
    assert_eq!(git(&origin, &["branch", "--list", "feat/x"]).await, "");
}

#[tokio::test]
async fn push_hides_the_credentials_of_a_url() {
    let tmp = tempfile::tempdir().unwrap();
    let (_origin, clone, _fork, url) = origin_clone_and_fork(tmp.path()).await;
    let svc = real_service(&clone);
    // Nothing listens on port 1, so git fails without leaving this machine.
    set(
        &clone,
        "branch.feat/x.pushRemote",
        "http://user:s3cret@127.0.0.1:1/r.git",
    )
    .await;
    let message = svc.push(None, None).await.unwrap_err().to_string();
    assert!(message.contains("http://127.0.0.1:1/r.git"), "{message}");
    assert!(!message.contains("s3cret"), "{message}");

    // git rewrites this URL to the fork's, so the push succeeds.
    let secret_url = "https://user:s3cret@example.invalid/r.git";
    set(&clone, &format!("url.{url}.insteadOf"), secret_url).await;
    let result = svc.push(None, Some(secret_url)).await.unwrap();
    assert_eq!(result, pushed_to("https://example.invalid/r.git"));
}
