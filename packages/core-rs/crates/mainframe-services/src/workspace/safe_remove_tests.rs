use std::path::{Path, PathBuf};

use tempfile::TempDir;

use super::super::worktree::branch_exists;
use super::*;

fn git(cwd: &Path, args: &[&str]) {
    let out = std::process::Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

fn commit(cwd: &Path, file: &str) {
    std::fs::write(cwd.join(file), file).unwrap();
    git(cwd, &["add", "."]);
    git(cwd, &["commit", "-q", "-m", file]);
}

/// A repository on `main` with one commit and a linked worktree on `feat/x`.
fn repo_with_worktree() -> (TempDir, PathBuf, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().join("repo");
    std::fs::create_dir(&repo).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    git(&repo, &["config", "user.email", "t@t.dev"]);
    git(&repo, &["config", "user.name", "Tester"]);
    git(&repo, &["config", "commit.gpgsign", "false"]);
    commit(&repo, "base.txt");
    let wt = dir.path().join("wt");
    git(
        &repo,
        &[
            "worktree",
            "add",
            "-q",
            "-b",
            "feat/x",
            wt.to_str().unwrap(),
        ],
    );
    (dir, repo, wt)
}

async fn remove(repo: &Path, wt: &Path, branch: Option<&str>) -> WorktreeRemoval {
    remove_worktree_keeping_work(repo.to_str().unwrap(), wt.to_str().unwrap(), branch).await
}

async fn has_branch(repo: &Path, branch: &str) -> bool {
    branch_exists(repo.to_str().unwrap(), branch).await
}

#[tokio::test]
async fn removes_a_clean_worktree_and_a_branch_with_no_commits_of_its_own() {
    let (_dir, repo, wt) = repo_with_worktree();

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::Removed
    );

    assert!(!wt.exists());
    assert!(!has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn keeps_a_worktree_with_a_modified_tracked_file() {
    let (_dir, repo, wt) = repo_with_worktree();
    std::fs::write(wt.join("base.txt"), "edited").unwrap();

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::UncommittedChanges
    );

    assert_eq!(
        std::fs::read_to_string(wt.join("base.txt")).unwrap(),
        "edited"
    );
    assert!(has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn keeps_a_worktree_with_an_untracked_file_even_when_status_hides_them() {
    let (_dir, repo, wt) = repo_with_worktree();
    git(&repo, &["config", "status.showUntrackedFiles", "no"]);
    std::fs::write(wt.join("notes.txt"), "mine").unwrap();

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::UncommittedChanges
    );

    assert!(wt.join("notes.txt").exists());
    assert!(has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn removes_the_worktree_but_keeps_a_branch_whose_commits_exist_nowhere_else() {
    let (_dir, repo, wt) = repo_with_worktree();
    commit(&wt, "work.txt");

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::BranchKept
    );

    assert!(!wt.exists());
    assert!(has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn keeps_both_branches_when_the_worktree_switched_to_another_one() {
    let (_dir, repo, wt) = repo_with_worktree();
    git(&wt, &["checkout", "-q", "-b", "feat/next"]);

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::BranchKept
    );
    assert!(!wt.exists());
    for branch in ["feat/x", "feat/next"] {
        assert!(has_branch(&repo, branch).await, "{branch}");
    }
}

#[tokio::test]
async fn deletes_a_branch_whose_commits_another_branch_holds() {
    let (_dir, repo, wt) = repo_with_worktree();
    commit(&wt, "work.txt");
    git(&repo, &["merge", "-q", "--ff-only", "feat/x"]);

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::Removed
    );

    assert!(!has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn deletes_a_branch_whose_commits_were_pushed() {
    let (dir, repo, wt) = repo_with_worktree();
    let remote = dir.path().join("remote.git");
    git(
        dir.path(),
        &["init", "-q", "--bare", remote.to_str().unwrap()],
    );
    git(
        &repo,
        &["remote", "add", "origin", remote.to_str().unwrap()],
    );
    commit(&wt, "work.txt");
    git(&wt, &["push", "-q", "origin", "feat/x"]);

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::Removed
    );

    assert!(!has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn keeps_a_clean_worktree_whose_detached_head_holds_commits_no_ref_has() {
    let (_dir, repo, wt) = repo_with_worktree();
    git(&wt, &["checkout", "-q", "--detach"]);
    commit(&wt, "work.txt");

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::UnpushedCommits
    );

    assert!(wt.join("work.txt").exists());
    assert!(has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn removes_a_detached_worktree_that_has_no_branch_to_delete() {
    let (_dir, repo, wt) = repo_with_worktree();
    git(&wt, &["checkout", "-q", "--detach"]);

    assert_eq!(remove(&repo, &wt, None).await, WorktreeRemoval::Removed);

    assert!(!wt.exists());
    assert!(has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn refuses_the_main_checkout_and_keeps_the_branch() {
    let (_dir, repo, _wt) = repo_with_worktree();
    git(&repo, &["branch", "keep"]);

    assert_eq!(
        remove(&repo, &repo, Some("keep")).await,
        WorktreeRemoval::Refused
    );

    assert!(repo.join(".git").is_dir());
    assert!(has_branch(&repo, "keep").await);
}

#[tokio::test]
async fn refuses_a_directory_that_is_not_a_worktree() {
    let (dir, repo, _wt) = repo_with_worktree();
    let other = dir.path().join("other");
    std::fs::create_dir(&other).unwrap();
    std::fs::write(other.join("notes.txt"), "mine").unwrap();

    assert_eq!(
        remove(&repo, &other, Some("feat/x")).await,
        WorktreeRemoval::Refused
    );

    assert!(other.join("notes.txt").exists());
    assert!(has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn refuses_a_worktree_whose_git_metadata_was_pruned() {
    let (_dir, repo, wt) = repo_with_worktree();
    std::fs::remove_dir_all(repo.join(".git/worktrees/wt")).unwrap();

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::Refused
    );

    assert!(wt.join("base.txt").exists());
    assert!(has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn a_missing_directory_loses_its_registration_and_only_a_branch_without_own_commits() {
    let (_dir, repo, wt) = repo_with_worktree();
    std::fs::remove_dir_all(&wt).unwrap();
    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::Removed
    );
    assert!(!has_branch(&repo, "feat/x").await);

    let (_dir, repo, wt) = repo_with_worktree();
    commit(&wt, "work.txt");
    std::fs::remove_dir_all(&wt).unwrap();
    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::BranchKept
    );
    assert!(has_branch(&repo, "feat/x").await);
}

#[tokio::test]
async fn keeps_a_worktree_whose_edit_git_status_was_told_to_skip() {
    for flag in ["--assume-unchanged", "--skip-worktree"] {
        let (_dir, repo, wt) = repo_with_worktree();
        git(&wt, &["update-index", flag, "base.txt"]);
        std::fs::write(wt.join("base.txt"), "my unsaved edit").unwrap();

        assert_eq!(
            remove(&repo, &wt, Some("feat/x")).await,
            WorktreeRemoval::Refused
        );
        assert!(wt.join("base.txt").exists(), "{flag}");
    }
}

#[tokio::test]
async fn removes_a_sparse_worktree_whose_skipped_file_is_not_on_disk() {
    let (_dir, repo, wt) = repo_with_worktree();
    git(&wt, &["update-index", "--skip-worktree", "base.txt"]);
    std::fs::remove_file(wt.join("base.txt")).unwrap();

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::Removed
    );
}

#[tokio::test]
async fn keeps_commits_only_a_per_worktree_ref_holds() {
    let (_dir, repo, wt) = repo_with_worktree();
    commit(&wt, "wip.txt");
    git(&wt, &["update-ref", "refs/worktree/keep", "HEAD"]);
    git(&wt, &["reset", "-q", "--hard", "HEAD~1"]);

    assert_eq!(
        remove(&repo, &wt, Some("feat/x")).await,
        WorktreeRemoval::UnpushedCommits
    );
    assert!(wt.exists());
}
