use std::path::{Path, PathBuf};
use std::process::Command;

use super::{linked_worktree, removal_identity};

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

fn repo_in(root: &Path, name: &str) -> PathBuf {
    let repo = root.join(name);
    std::fs::create_dir(&repo).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    git(&repo, &["config", "user.email", "t@t.dev"]);
    git(&repo, &["config", "user.name", "Tester"]);
    git(&repo, &["config", "commit.gpgsign", "false"]);
    std::fs::write(repo.join("base.txt"), "base").unwrap();
    git(&repo, &["add", "."]);
    git(&repo, &["commit", "-q", "-m", "base"]);
    repo
}

fn root() -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = std::fs::canonicalize(dir.path()).unwrap();
    (dir, root)
}

#[tokio::test]
async fn only_the_projects_own_linked_worktree_is_a_target() {
    let (_dir, root) = root();
    let repo = repo_in(&root, "repo");
    let other = repo_in(&root, "other");
    let (own, foreign) = (root.join("own"), root.join("foreign"));
    git(&repo, &["worktree", "add", "-q", "-b", "a", s(&own)]);
    git(&other, &["worktree", "add", "-q", "-b", "b", s(&foreign)]);
    let plain = root.join("plain");
    std::fs::create_dir(&plain).unwrap();

    let cases = [
        ("own linked worktree", own.as_path(), true),
        ("main checkout", repo.as_path(), false),
        ("another repository's worktree", foreign.as_path(), false),
        ("plain directory", plain.as_path(), false),
    ];
    for (name, target, expected) in cases {
        assert_eq!(
            linked_worktree(s(&repo), s(target)).await.is_some(),
            expected,
            "{name}"
        );
    }
    let found = linked_worktree(s(&repo), s(&own)).await.unwrap();
    assert_eq!(found.registered_at, s(&own));
    assert_eq!(found.head.as_deref(), Some("refs/heads/a"));
    std::fs::create_dir(own.join("sub")).unwrap();
    assert!(
        linked_worktree(s(&repo), s(&own.join("sub")))
            .await
            .is_none(),
        "subfolder"
    );
}

#[tokio::test]
async fn identity_changes_when_the_losses_change_at_equal_counts() {
    let (_dir, root) = root();
    let repo = repo_in(&root, "repo");
    let wt = root.join("wt");
    git(&repo, &["worktree", "add", "-q", "-b", "feat", s(&wt)]);
    std::fs::write(wt.join("one.txt"), "1").unwrap();
    std::fs::write(wt.join("c.txt"), "c").unwrap();
    git(&wt, &["add", "c.txt"]);
    git(&wt, &["commit", "-q", "-m", "unique"]);
    let read = || removal_identity(s(&repo), s(&wt), Some("feat"));

    let first = read().await.unwrap();
    assert!(first.branch_tip.is_some());
    assert_eq!(read().await.unwrap(), first, "unchanged worktree");

    std::fs::remove_file(wt.join("one.txt")).unwrap();
    std::fs::write(wt.join("two.txt"), "2").unwrap();
    let replaced = read().await.unwrap();
    assert_ne!(replaced, first, "one dirty file swapped for another");

    git(&wt, &["commit", "-q", "--amend", "-m", "amended"]);
    assert_ne!(read().await.unwrap(), replaced, "unique commit amended");
}

/// Edits the token must notice although `git status` reads the same before and after.
#[tokio::test]
async fn identity_changes_when_content_changes_under_the_same_status() {
    let (_dir, root) = root();
    let repo = repo_in(&root, "repo");
    let wt = root.join("wt");
    git(&repo, &["worktree", "add", "-q", "-b", "feat", s(&wt)]);
    let file = wt.join("staged.txt");
    std::fs::write(&file, "one").unwrap();
    git(&wt, &["add", "staged.txt"]);
    std::fs::write(&file, "three").unwrap();
    let status = || git(&wt, &["status", "--porcelain"]);
    let read = || removal_identity(s(&repo), s(&wt), Some("feat"));
    let (before, first) = (status(), read().await.unwrap());

    let other = git(&wt, &["hash-object", "-w", "--no-filters", "base.txt"]);
    let staged = format!("100644,{other},staged.txt");
    git(&wt, &["update-index", "--cacheinfo", &staged]);
    assert_eq!(status(), before, "premise: status unchanged");
    let restaged = read().await.unwrap();
    assert_ne!(restaged, first, "different staged blob, same working file");

    let modified = std::fs::metadata(&file).unwrap().modified().unwrap();
    std::fs::write(&file, "THREE").unwrap();
    std::fs::File::options()
        .write(true)
        .open(&file)
        .unwrap()
        .set_modified(modified)
        .unwrap();
    assert_eq!(status(), before, "premise: status unchanged");
    assert_ne!(
        read().await.unwrap(),
        restaged,
        "same size and time, other bytes"
    );
}
