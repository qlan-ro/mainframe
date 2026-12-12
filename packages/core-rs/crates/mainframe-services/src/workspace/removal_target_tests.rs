use std::path::{Path, PathBuf};
use std::process::Command;

use super::{is_worktree_of, removal_identity};

fn git(cwd: &Path, args: &[&str]) {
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
            is_worktree_of(s(&repo), s(target)).await,
            expected,
            "{name}"
        );
    }
    std::fs::create_dir(own.join("sub")).unwrap();
    assert!(
        !is_worktree_of(s(&repo), s(&own.join("sub"))).await,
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
    assert_eq!(read().await.unwrap(), first, "unchanged worktree");

    std::fs::remove_file(wt.join("one.txt")).unwrap();
    std::fs::write(wt.join("two.txt"), "2").unwrap();
    let replaced = read().await.unwrap();
    assert_ne!(replaced, first, "one dirty file swapped for another");

    git(&wt, &["commit", "-q", "--amend", "-m", "amended"]);
    assert_ne!(read().await.unwrap(), replaced, "unique commit amended");
}
