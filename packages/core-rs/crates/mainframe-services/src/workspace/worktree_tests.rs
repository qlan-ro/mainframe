use super::*;

async fn run_git(cwd: &str, args: &[&str]) {
    let status = tokio::process::Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .await
        .expect("git available");
    assert!(status.status.success(), "git {args:?} failed");
}

async fn init_repo(repo: &str) {
    run_git(repo, &["init", "-q", "-b", "main"]).await;
    run_git(repo, &["config", "user.email", "t@t.dev"]).await;
    run_git(repo, &["config", "user.name", "Tester"]).await;
    run_git(repo, &["config", "commit.gpgsign", "false"]).await;
    run_git(repo, &["commit", "-q", "--allow-empty", "-m", "init"]).await;
}

async fn repo_with_commit() -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    init_repo(dir.path().to_str().unwrap()).await;
    dir
}

async fn add_linked(repo: &str, path: &Path, branch: &str) {
    run_git(
        repo,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            branch,
            path.to_str().unwrap(),
        ],
    )
    .await;
}

fn canonical(path: &Path) -> String {
    std::fs::canonicalize(path)
        .unwrap()
        .to_string_lossy()
        .into_owned()
}

#[test]
fn short_branch_strips_only_the_leading_refs_heads() {
    assert_eq!(
        short_branch("refs/heads/feat/switch-offer"),
        "feat/switch-offer"
    );
    assert_eq!(
        short_branch("refs/heads/feat/refs/heads/x"),
        "feat/refs/heads/x"
    );
}

/// A `.git` file (linked worktree) or directory (main checkout) counts; an
/// orphaned stub directory does not.
#[test]
fn worktree_presence_requires_a_git_entry() {
    let dir = tempfile::tempdir().unwrap();
    let linked = dir.path().join("linked");
    let main = dir.path().join("repo");
    let stub = dir.path().join("agent-stub");
    std::fs::create_dir(&linked).unwrap();
    std::fs::write(linked.join(".git"), "gitdir: /repo/.git/worktrees/linked\n").unwrap();
    std::fs::create_dir_all(main.join(".git")).unwrap();
    std::fs::create_dir(&stub).unwrap();
    assert!(is_worktree_present(linked.to_str().unwrap()), "linked");
    assert!(is_worktree_present(main.to_str().unwrap()), "main checkout");
    assert!(!is_worktree_present(stub.to_str().unwrap()), "stub");
}

/// Only a live linked worktree is reusable; checkout recovers a branch whose
/// worktree was deleted and checks branches out at the standard path.
#[tokio::test]
async fn finds_reusable_worktrees_and_checks_out_at_the_standard_path() {
    let dir = repo_with_commit().await;
    let repo = dir.path().to_str().unwrap();
    let linked = dir.path().join("wt");
    add_linked(repo, &linked, "feat/x").await;
    run_git(repo, &["branch", "idle"]).await;
    assert_eq!(
        find_branch_worktree(repo, "feat/x").await,
        Some(canonical(&linked))
    );
    assert_eq!(find_branch_worktree(repo, "idle").await, None);
    assert_eq!(
        find_branch_worktree(repo, "main").await,
        None,
        "main checkout is never reusable"
    );

    std::fs::remove_dir_all(&linked).unwrap();
    assert_eq!(
        find_branch_worktree(repo, "feat/x").await,
        None,
        "deleted directory skipped"
    );

    for (branch, dir_name) in [("feat/x", "feat-x"), ("idle", "idle")] {
        let info = checkout_worktree(repo, ".worktrees", branch).await.unwrap();
        let expected = dir.path().join(".worktrees").join(dir_name);
        let worktree_path = expected.to_string_lossy().to_string();
        let branch_name = branch.to_string();
        assert_eq!(
            info,
            WorktreeInfo {
                worktree_path,
                branch_name
            },
            "{branch}"
        );
        assert!(is_worktree_present(&info.worktree_path), "{branch}");
        assert_eq!(
            find_branch_worktree(repo, branch).await,
            Some(canonical(&expected)),
            "{branch}"
        );
    }
}

/// Otherwise the old path of a project the user moved would look available again.
#[tokio::test]
async fn a_missing_project_folder_is_refused_and_not_recreated() {
    let parent = tempfile::tempdir().unwrap();
    let moved = parent.path().join("moved");
    let project = moved.to_str().unwrap();

    let created = create_worktree(project, ".worktrees", "main", "feat/x").await;
    let checked_out = checkout_worktree(project, ".worktrees", "feat/x").await;

    assert!(created.is_err() && checked_out.is_err());
    assert!(!moved.exists());
}

#[path = "worktree_remove_tests.rs"]
mod remove;

/// Otherwise the worktree's pulls and pushes would go to `origin/main`.
#[tokio::test]
async fn a_worktree_branch_does_not_track_the_remote_branch_it_starts_from() {
    let origin = repo_with_commit().await;
    let parent = tempfile::tempdir().unwrap();
    let origin_path = origin.path().to_str().unwrap();
    run_git(
        parent.path().to_str().unwrap(),
        &["clone", "-q", origin_path, "clone"],
    )
    .await;
    let clone = parent.path().join("clone");
    let clone = clone.to_str().unwrap();

    create_worktree(clone, ".worktrees", "origin/main", "feat/x")
        .await
        .unwrap();

    let upstream = exec_git(
        &["rev-parse", "--verify", "feat/x@{upstream}"],
        clone,
        GitTimeout::Default,
    )
    .await;
    assert!(upstream.is_err(), "{upstream:?}");
}
