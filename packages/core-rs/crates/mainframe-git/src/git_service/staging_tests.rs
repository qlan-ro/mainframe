use crate::git_parse::{DiffEntry, parse_status_buckets};
use crate::git_service::test_support::{commit_listed, git, init_repo, real_service};

#[tokio::test]
async fn stage_and_unstage_match_names_literally() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);
    tokio::fs::write(dir.join("a*.txt"), "x\n").await.unwrap();
    tokio::fs::write(dir.join("ab.txt"), "y\n").await.unwrap();

    svc.stage(&["a*.txt".to_string()]).await.unwrap();
    let buckets = parse_status_buckets(&svc.status_raw().await.unwrap());
    assert_eq!(buckets.staged, vec!["a*.txt".to_string()]);
    assert_eq!(buckets.untracked, vec!["ab.txt".to_string()]);

    git(dir, &["add", "ab.txt"]).await;
    svc.unstage(&["a*.txt".to_string()]).await.unwrap();
    let buckets = parse_status_buckets(&svc.status_raw().await.unwrap());
    assert_eq!(buckets.staged, vec!["ab.txt".to_string()]);
}

#[tokio::test]
async fn commit_on_a_detached_head_returns_the_full_sha() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["checkout", "-q", "--detach"]).await;
    let svc = real_service(dir);
    tokio::fs::write(dir.join("README.md"), "# Changed\n")
        .await
        .unwrap();

    let sha = commit_listed(&svc, "detached work").await.unwrap();
    assert_eq!(sha, git(dir, &["rev-parse", "HEAD"]).await);
}

#[tokio::test]
async fn current_branch_during_a_stopped_rebase_is_the_rebased_branch() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["checkout", "-q", "-b", "feat"]).await;
    tokio::fs::write(dir.join("README.md"), "feat\n")
        .await
        .unwrap();
    git(dir, &["commit", "-qam", "feat"]).await;
    git(dir, &["checkout", "-q", "main"]).await;
    tokio::fs::write(dir.join("README.md"), "main\n")
        .await
        .unwrap();
    git(dir, &["commit", "-qam", "main"]).await;
    git(dir, &["checkout", "-q", "feat"]).await;
    let svc = real_service(dir);
    svc.rebase("main").await.unwrap();

    assert_eq!(svc.current_branch().await.unwrap(), "feat");
    let branches = svc.branches().await.unwrap();
    let names: Vec<_> = branches.local.iter().map(|b| b.name.as_str()).collect();
    assert_eq!(names, ["feat", "main"]);
}

#[tokio::test]
async fn diff_name_status_reports_non_ascii_paths_verbatim() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let base = git(dir, &["rev-parse", "HEAD"]).await;
    tokio::fs::write(dir.join("café.txt"), "x\n").await.unwrap();
    tokio::fs::write(dir.join("a*.txt"), "x\n").await.unwrap();
    tokio::fs::write(dir.join("ab.txt"), "x\n").await.unwrap();
    git(dir, &["add", "-A"]).await;
    git(dir, &["commit", "-qm", "add"]).await;
    let svc = real_service(dir);

    let added = |path: &str| DiffEntry {
        status: "A".to_string(),
        path: path.to_string(),
        old_path: None,
    };
    let range = format!("{base}..HEAD");
    assert_eq!(
        svc.diff_name_status(&range, &[]).await.unwrap(),
        vec![added("a*.txt"), added("ab.txt"), added("café.txt")]
    );
    assert_eq!(
        svc.diff_name_status(&range, &["a*.txt".to_string()])
            .await
            .unwrap(),
        vec![added("a*.txt")]
    );
}

#[tokio::test]
async fn push_names_the_branch_when_a_tag_shares_its_name() {
    let tmp = tempfile::tempdir().unwrap();
    let origin = tmp.path().join("origin");
    tokio::fs::create_dir(&origin).await.unwrap();
    init_repo(&origin).await;
    let clone = crate::git_service::test_support::clone_repo(&origin).await;
    git(&clone, &["checkout", "-q", "-b", "release"]).await;
    git(&clone, &["tag", "release"]).await;
    let svc = real_service(&clone);

    svc.push(None, None).await.unwrap();
    assert!(
        !git(&origin, &["rev-parse", "--verify", "refs/heads/release"])
            .await
            .is_empty()
    );
}
