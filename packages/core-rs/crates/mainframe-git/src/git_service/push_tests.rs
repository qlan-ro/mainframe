use std::path::Path;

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
