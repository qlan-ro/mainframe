//! Work a removal would take along without `git status` or the loss list naming it.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use super::super::{
    AgreedLoss, BranchAt, RemovalLoss, branch_tip, remove_worktree, remove_worktree_keeping_work,
    work_lost_by_removal,
};
use crate::workspace::BranchRule;

fn git(cwd: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

fn s(path: &Path) -> &str {
    path.to_str().unwrap()
}

fn commit_file(cwd: &Path, file: &str) {
    std::fs::write(cwd.join(file), file).unwrap();
    git(cwd, &["add", "."]);
    // A clone does not copy the source's identity, so commits carry their own.
    let identity = ["-c", "user.name=Tester", "-c", "user.email=t@t.dev"];
    let unsigned = ["-c", "commit.gpgsign=false", "commit", "-q", "-m", file];
    git(cwd, &[&identity[..], &unsigned[..]].concat());
}

fn init_repo(root: &Path) -> PathBuf {
    let repo = root.join("repo");
    std::fs::create_dir(&repo).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    git(&repo, &["config", "user.email", "t@t.dev"]);
    git(&repo, &["config", "user.name", "Tester"]);
    git(&repo, &["config", "commit.gpgsign", "false"]);
    commit_file(&repo, "base.txt");
    repo
}

fn real_tempdir() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(dir.path()).unwrap();
    (dir, root)
}

#[tokio::test]
async fn keeps_a_worktree_holding_one_registered_under_another_case() {
    let (_dir, root) = real_tempdir();
    let repo = init_repo(&root);
    std::fs::write(repo.join(".gitignore"), ".worktrees/\n").unwrap();
    git(&repo, &["add", "."]);
    git(&repo, &["commit", "-q", "-m", "ignore"]);
    let outer = root.join("outer");
    git(&repo, &["worktree", "add", "-q", "-b", "outer", s(&outer)]);
    let alias = root.join("OUTER");
    if !alias.exists() {
        return; // case-sensitive filesystem: no alias to register through
    }
    let inner = alias.join(".worktrees").join("inner");
    git(&outer, &["worktree", "add", "-q", "-b", "inner", s(&inner)]);
    std::fs::write(inner.join("unsaved.txt"), "work").unwrap();

    let lost = work_lost_by_removal(s(&repo), s(&outer), Some("outer")).await;
    let kept = remove_worktree_keeping_work(
        s(&repo),
        s(&outer),
        Some("outer"),
        BranchRule::Saved,
        &AgreedLoss::default(),
    )
    .await;

    assert!(
        inner.join("unsaved.txt").exists(),
        "nested worktree's unsaved file was deleted; loss list {lost:?}, removal {kept:?}"
    );
}

#[tokio::test]
async fn keeps_files_inside_an_uninitialised_submodule_directory() {
    let (_dir, root) = real_tempdir();
    let repo = init_repo(&root);
    let head = git(&repo, &["rev-parse", "HEAD"]);
    let entry = format!("160000,{head},vendor/lib");
    git(&repo, &["update-index", "--add", "--cacheinfo", &entry]);
    git(&repo, &["commit", "-q", "-m", "gitlink"]);
    let wt = root.join("wt");
    git(&repo, &["worktree", "add", "-q", "-b", "feat", s(&wt)]);
    std::fs::create_dir_all(wt.join("vendor/lib")).unwrap();
    std::fs::write(wt.join("vendor/lib/work.txt"), "work").unwrap();

    let lost = work_lost_by_removal(s(&repo), s(&wt), Some("feat")).await;
    let kept = remove_worktree_keeping_work(
        s(&repo),
        s(&wt),
        Some("feat"),
        BranchRule::Saved,
        &AgreedLoss::default(),
    )
    .await;

    assert!(
        wt.join("vendor/lib/work.txt").exists(),
        "file in an unpopulated gitlink dir was deleted; loss list {lost:?}, removal {kept:?}"
    );
}

#[tokio::test]
async fn keeps_detached_commits_only_a_paused_rebase_holds() {
    let (_dir, root) = real_tempdir();
    let repo = init_repo(&root);
    let wt = root.join("wt");
    git(&repo, &["worktree", "add", "-q", "--detach", s(&wt)]);
    commit_file(&wt, "detached.txt");
    let work = git(&wt, &["rev-parse", "HEAD"]);
    let editor = root.join("seq-editor.sh");
    std::fs::write(
        &editor,
        "#!/bin/sh\nprintf 'break\\n' | cat - \"$1\" > \"$1.t\" && mv \"$1.t\" \"$1\"\n",
    )
    .unwrap();
    std::fs::set_permissions(&editor, std::fs::Permissions::from_mode(0o755)).unwrap();
    let rebase = Command::new("git")
        .args(["rebase", "-i", "HEAD~1"])
        .env("GIT_SEQUENCE_EDITOR", &editor)
        .current_dir(&wt)
        .output()
        .unwrap();
    let state = git(&wt, &["rev-parse", "--git-path", "rebase-merge"]);
    assert!(wt.join(state).is_dir(), "rebase did not pause: {rebase:?}");

    let lost = work_lost_by_removal(s(&repo), s(&wt), Some("none")).await;
    let kept = remove_worktree_keeping_work(
        s(&repo),
        s(&wt),
        None,
        BranchRule::Saved,
        &AgreedLoss::default(),
    )
    .await;

    assert!(
        wt.exists(),
        "commit {work} only the paused rebase held is now unreachable; loss list {lost:?}, removal {kept:?}"
    );
}

#[tokio::test]
async fn a_forced_delete_only_deletes_a_branch_stored_under_the_given_name() {
    let (_dir, root) = real_tempdir();
    let repo = init_repo(&root);
    git(&repo, &["switch", "-q", "-c", "precious"]);
    commit_file(&repo, "unpushed.txt");
    git(&repo, &["switch", "-q", "main"]);
    let wt = root.join("wt");
    git(&repo, &["worktree", "add", "-q", "-b", "feat", s(&wt)]);
    std::fs::write(wt.join("draft.txt"), "draft").unwrap();

    // The route's sentence is built from this list; once acknowledged it runs `remove_worktree`.
    let lost = work_lost_by_removal(s(&repo), s(&wt), Some("@{-1}")).await;
    let tip = branch_tip(s(&repo), "@{-1}").await;
    let branch = tip.as_deref().map(|tip| BranchAt { name: "@{-1}", tip });
    let _ = remove_worktree(s(&repo), s(&wt), branch, false).await;

    let survives = Command::new("git")
        .args(["rev-parse", "--verify", "--quiet", "refs/heads/precious"])
        .current_dir(&repo)
        .status()
        .unwrap()
        .success();
    assert!(
        survives
            || lost
                .iter()
                .any(|loss| matches!(loss, RemovalLoss::BranchCommits(_))),
        "branch precious and its unpushed commit were deleted; the loss list named only {lost:?}"
    );
}

#[tokio::test]
async fn keeps_a_repository_inside_an_ignored_or_untracked_folder() {
    for nested in ["vendor/clone", "vendor/deep/other-worktree", "loose/clone"] {
        let (_dir, root) = real_tempdir();
        let repo = init_repo(&root);
        std::fs::write(repo.join(".gitignore"), "vendor/\n").unwrap();
        git(&repo, &["add", ".gitignore"]);
        git(&repo, &["commit", "-q", "-m", "ignore vendor"]);
        let wt = root.join("wt");
        git(&repo, &["worktree", "add", "-q", "-b", "feat", s(&wt)]);
        let elsewhere = root.join("elsewhere");
        std::fs::create_dir(&elsewhere).unwrap();
        let other = init_repo(&elsewhere);
        let inside = wt.join(nested);
        if nested.ends_with("clone") {
            git(&root, &["clone", "-q", s(&other), s(&inside)]);
            commit_file(&inside, "only-here.txt");
        } else {
            git(&other, &["worktree", "add", "-q", "-b", "side", s(&inside)]);
            std::fs::write(inside.join("only-here.txt"), "work").unwrap();
        }

        let lost = work_lost_by_removal(s(&repo), s(&wt), Some("feat")).await;
        let kept = remove_worktree_keeping_work(
            s(&repo),
            s(&wt),
            Some("feat"),
            BranchRule::Saved,
            &AgreedLoss::default(),
        )
        .await;

        assert!(
            inside.join("only-here.txt").exists(),
            "{nested} was deleted; loss list {lost:?}, removal {kept:?}"
        );
        let named = RemovalLoss::NestedRepository(s(&inside).to_owned());
        assert!(lost.contains(&named), "{lost:?}");
    }
}
