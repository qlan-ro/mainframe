use std::path::{Path, PathBuf};

use tempfile::TempDir;

use super::super::branch_delete::branch_tip;
use super::super::safe_remove::{
    AgreedLoss, BranchRule, WorktreeRemoval, remove_worktree_keeping_work,
};
use super::*;

fn git(cwd: &Path, args: &[&str]) {
    let out = std::process::Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    let error = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "git {args:?}: {error}");
}

fn write(cwd: &Path, file: &str, text: &str, subject: &str) {
    std::fs::write(cwd.join(file), text).unwrap();
    git(cwd, &["add", "."]);
    git(cwd, &["commit", "-q", "-m", subject]);
}

const LINES: &str = "one\ntwo\nthree\nfour\nfive\nsix\nseven\n";

/// A repository on `main` and two commits on `feat`, on the same file.
fn repo() -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().join("repo");
    std::fs::create_dir_all(repo.join("app")).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    git(&repo, &["config", "user.email", "t@t.dev"]);
    git(&repo, &["config", "user.name", "Tester"]);
    git(&repo, &["config", "commit.gpgsign", "false"]);
    write(&repo, "app/a.txt", LINES, "base");
    git(&repo, &["checkout", "-q", "-b", "feat"]);
    write(&repo, "app/a.txt", &LINES.replace("one", "1"), "first");
    write(
        &repo,
        "app/a.txt",
        &LINES.replace("one", "1").replace("two", "2"),
        "second",
    );
    git(&repo, &["checkout", "-q", "main"]);
    (dir, repo)
}

async fn work(repo: &Path) -> BranchWork {
    let at = repo.to_str().unwrap();
    let tip = branch_tip(at, "feat").await.unwrap();
    branch_work(at, "feat", &tip).await.unwrap()
}

fn subjects(commits: &[LooseCommit]) -> Vec<&str> {
    commits.iter().map(|c| c.subject.as_str()).collect()
}

fn squash(repo: &Path) {
    git(repo, &["merge", "-q", "--squash", "feat"]);
    git(repo, &["commit", "-q", "-m", "feat (#1)"]);
}

#[tokio::test]
async fn an_unmerged_branch_names_its_commits_newest_first() {
    let (_dir, repo) = repo();
    let work = work(&repo).await;
    assert_eq!(work.base.as_deref(), Some("main"));
    assert_eq!(subjects(&work.missing), ["second", "first"]);
    assert_eq!(work.nowhere, work.missing);
    assert!(!work.is_saved());
}

#[tokio::test]
async fn a_squashed_branch_is_saved_also_when_main_moved_beside_its_lines() {
    let (_dir, repo) = repo();
    // Changes the lines around the branch's, so the two patches differ in context.
    write(&repo, "app/a.txt", &LINES.replace("four", "4"), "beside");
    squash(&repo);
    write(&repo, "app/a.txt", "rewritten\n", "later");
    assert_eq!(work(&repo.join("app")).await.missing, []);
}

#[tokio::test]
async fn a_commit_made_after_the_squash_is_the_only_one_named() {
    let (_dir, repo) = repo();
    squash(&repo);
    git(&repo, &["checkout", "-q", "feat"]);
    write(&repo, "app/b.txt", "badge", "Round the badge count");
    let work = work(&repo).await;
    assert_eq!(subjects(&work.missing), ["Round the badge count"]);
}

#[tokio::test]
async fn work_tried_and_taken_back_after_the_squash_is_still_named() {
    let (_dir, repo) = repo();
    squash(&repo);
    git(&repo, &["checkout", "-q", "feat"]);
    let later = |args: &[&str]| {
        let out = std::process::Command::new("git")
            .args(args)
            .env("GIT_COMMITTER_DATE", "2099-01-01T00:00:00Z")
            .current_dir(&repo)
            .status();
        assert!(out.unwrap().success());
    };
    std::fs::write(repo.join("app/b.txt"), "try").unwrap();
    git(&repo, &["add", "."]);
    later(&["commit", "-q", "-m", "try"]);
    later(&["revert", "--no-edit", "HEAD"]);
    let work = work(&repo).await;
    assert_eq!(subjects(&work.missing), ["Revert \"try\"", "try"]);
}

#[tokio::test]
async fn a_rebased_branch_is_saved_and_a_branch_updated_from_main_before_its_squash_too() {
    let (_dir, rebased) = repo();
    write(&rebased, "app/c.txt", "c", "beside");
    git(&rebased, &["cherry-pick", "main..feat"]);
    assert_eq!(work(&rebased).await.missing, []);

    let (_dir, updated) = repo();
    write(&updated, "app/c.txt", "c", "beside");
    git(&updated, &["checkout", "-q", "feat"]);
    git(&updated, &["merge", "-q", "--no-edit", "main"]);
    git(&updated, &["checkout", "-q", "main"]);
    squash(&updated);
    assert_eq!(work(&updated).await.missing, []);
}

#[tokio::test]
async fn a_change_that_differs_only_in_spaces_is_not_the_same_change() {
    let (_dir, repo) = repo();
    git(&repo, &["checkout", "-q", "-B", "feat", "main"]);
    write(
        &repo,
        "app/a.txt",
        &LINES.replace("one", "    one"),
        "indent by four",
    );
    git(&repo, &["checkout", "-q", "main"]);
    write(
        &repo,
        "app/a.txt",
        &LINES.replace("one", "  one"),
        "indent by two",
    );
    assert_eq!(subjects(&work(&repo).await.missing), ["indent by four"]);
}

#[tokio::test]
async fn a_merge_on_the_server_counts_once_origin_is_read_and_its_deleted_branch_does_not_matter() {
    let (dir, repo) = repo();
    let remote = dir.path().join("remote.git");
    let at = remote.to_str().unwrap();
    git(dir.path(), &["init", "-q", "--bare", "-b", "main", at]);
    git(&repo, &["remote", "add", "origin", at]);
    git(&repo, &["push", "-q", "origin", "main", "feat"]);
    let server = dir.path().join("server");
    git(dir.path(), &["clone", "-q", at, server.to_str().unwrap()]);
    git(&server, &["config", "user.email", "t@t.dev"]);
    git(&server, &["config", "user.name", "Tester"]);
    git(&server, &["merge", "-q", "--squash", "origin/feat"]);
    git(&server, &["commit", "-q", "-m", "feat (#1)"]);
    git(&server, &["push", "-q", "origin", "main", ":feat"]);

    let before = work(&repo).await;
    assert_eq!(before.missing.len(), 2);
    assert_eq!(before.nowhere, [], "origin's copy is still known here");
    assert!(!before.is_saved());

    let local = repo.to_str().unwrap();
    let tree = dir.path().join("tree");
    let tree = tree.to_str().unwrap();
    git(&repo, &["worktree", "add", "-q", tree, "feat"]);
    let kept = remove_worktree_keeping_work(
        local,
        tree,
        Some("feat"),
        BranchRule::Saved,
        &AgreedLoss::default(),
    )
    .await;
    assert_eq!(
        kept,
        WorktreeRemoval::BranchKept,
        "origin's copy may be pruned"
    );

    let base = default_branch(local).await.unwrap();
    assert!(refresh_default_branch(local, &base).await);
    assert!(
        !refresh_default_branch(local, &base).await,
        "nothing is new"
    );
    git(&repo, &["fetch", "-q", "--prune", "origin"]);
    assert_eq!(work(&repo).await.missing, []);
}
