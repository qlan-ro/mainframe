use std::path::Path;

use crate::git_service::test_support::{git, origin_and_clone, real_service};

/// The upstream of `branch` on its remote, and that remote.
async fn upstream_and_remote(dir: &Path, branch: &str) -> (String, String) {
    let format = "--format=%(upstream:short)";
    let branch_ref = format!("refs/heads/{branch}");
    (
        git(dir, &["for-each-ref", format, &branch_ref]).await,
        git(dir, &["config", &format!("branch.{branch}.remote")]).await,
    )
}

#[tokio::test]
async fn rename_branch_drops_an_upstream_with_the_old_name() {
    let tmp = tempfile::tempdir().unwrap();
    let (origin, clone) = origin_and_clone(tmp.path()).await;
    git(&clone, &["remote", "rename", "origin", "fork"]).await;
    git(&clone, &["checkout", "-qb", "feat/old"]).await;
    git(&clone, &["push", "-q", "-u", "fork", "feat/old"]).await;
    let svc = real_service(&clone);

    svc.rename_branch("feat/old", "feat/new").await.unwrap();
    assert_eq!(
        upstream_and_remote(&clone, "feat/new").await,
        (String::new(), "fork".to_string())
    );

    git(&clone, &["commit", "--allow-empty", "-m", "work"]).await;
    svc.push(None, None).await.unwrap();
    let branches = svc.branches().await.unwrap().local;
    let renamed = branches.iter().find(|b| b.name == "feat/new").unwrap();
    assert_eq!(renamed.tracking.as_deref(), Some("fork/feat/new"));
    assert_eq!(renamed.ahead, Some(0));
    assert_eq!(
        git(&origin, &["rev-parse", "feat/new"]).await,
        git(&clone, &["rev-parse", "HEAD"]).await
    );
}

#[tokio::test]
async fn rename_branch_keeps_an_upstream_with_another_name() {
    let tmp = tempfile::tempdir().unwrap();
    let (_origin, clone) = origin_and_clone(tmp.path()).await;
    git(&clone, &["checkout", "-qb", "feat/old", "origin/main"]).await;
    let svc = real_service(&clone);

    svc.rename_branch("feat/old", "feat/new").await.unwrap();
    assert_eq!(
        upstream_and_remote(&clone, "feat/new").await,
        ("origin/main".to_string(), "origin".to_string())
    );
}
