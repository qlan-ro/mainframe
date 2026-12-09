use super::*;

#[test]
fn short_branch_strips_the_leading_refs_heads() {
    assert_eq!(
        short_branch("refs/heads/feat/switch-offer"),
        "feat/switch-offer"
    );
}

#[test]
fn short_branch_leaves_an_embedded_refs_heads_intact() {
    assert_eq!(
        short_branch("refs/heads/feat/refs/heads/x"),
        "feat/refs/heads/x"
    );
}

#[tokio::test]
async fn present_true_for_linked_worktree_git_file_pointer() {
    let dir = tempfile::tempdir().unwrap();
    let wt = dir.path().join("linked");
    tokio::fs::create_dir(&wt).await.unwrap();
    tokio::fs::write(wt.join(".git"), "gitdir: /repo/.git/worktrees/linked\n")
        .await
        .unwrap();
    assert!(is_worktree_present(wt.to_str().unwrap()));
}

#[tokio::test]
async fn present_true_for_main_checkout_git_directory() {
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().join("repo");
    tokio::fs::create_dir_all(repo.join(".git")).await.unwrap();
    assert!(is_worktree_present(repo.to_str().unwrap()));
}

#[tokio::test]
async fn present_false_for_orphaned_stub_dir() {
    let dir = tempfile::tempdir().unwrap();
    let stub = dir.path().join("agent-stub");
    tokio::fs::create_dir(&stub).await.unwrap();
    assert!(!is_worktree_present(stub.to_str().unwrap()));
}

async fn run_git(cwd: &str, args: &[&str]) {
    let status = tokio::process::Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .await
        .expect("git available");
    assert!(status.status.success(), "git {args:?} failed");
}

#[tokio::test]
async fn branch_exists_true_for_existing_false_for_missing() {
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().to_str().unwrap();
    run_git(repo, &["init", "-q"]).await;
    run_git(repo, &["config", "user.email", "t@t.dev"]).await;
    run_git(repo, &["config", "user.name", "Tester"]).await;
    tokio::fs::write(dir.path().join("f.txt"), "x")
        .await
        .unwrap();
    run_git(repo, &["add", "."]).await;
    run_git(repo, &["commit", "-q", "-m", "init"]).await;
    run_git(repo, &["branch", "feat-x"]).await;

    assert!(branch_exists(repo, "feat-x").await);
    assert!(!branch_exists(repo, "does-not-exist").await);
}

#[path = "worktree_checkout_tests.rs"]
mod checkout;

#[path = "worktree_remove_tests.rs"]
mod remove;
