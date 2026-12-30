use crate::git_service::test_support::{git, init_repo, real_service};

#[tokio::test]
async fn a_branch_created_from_a_moved_detached_head_keeps_its_commits() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["tag", "v1.0"]).await;
    git(dir, &["commit", "--allow-empty", "-m", "later on main"]).await;
    let svc = real_service(dir);
    svc.checkout("v1.0").await.unwrap();
    assert_eq!(svc.current_branch().await.unwrap(), "v1.0");
    git(dir, &["commit", "--allow-empty", "-m", "hotfix"]).await;
    let hotfix = git(dir, &["rev-parse", "HEAD"]).await;

    let list = svc.branches().await.unwrap();
    assert!(hotfix.starts_with(&list.current), "{}", list.current);
    let listed: Vec<_> = list
        .local
        .iter()
        .map(|b| (b.name.as_str(), b.current))
        .collect();
    assert_eq!(listed, [(list.current.as_str(), true), ("main", false)]);

    svc.create_branch("hotfix/1.0.1", Some(&list.current))
        .await
        .unwrap();
    assert_eq!(git(dir, &["rev-parse", "hotfix/1.0.1"]).await, hotfix);
}
