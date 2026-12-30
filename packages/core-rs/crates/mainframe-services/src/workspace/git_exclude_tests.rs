use std::path::Path;

use crate::workspace::create_worktree;

fn git(cwd: &Path, args: &[&str]) -> String {
    let out = std::process::Command::new("git")
        .args(args)
        .current_dir(cwd)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {args:?} failed: {out:?}");
    String::from_utf8(out.stdout).unwrap()
}

fn repo_with_file(path: &str) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join(path);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, "x\n").unwrap();
    git(dir.path(), &["init", "-q", "-b", "main"]);
    // Else the computer's own ignore list decides too.
    git(dir.path(), &["config", "core.excludesFile", "/dev/null"]);
    git(dir.path(), &["add", "-A"]);
    let identity = ["-c", "user.name=T", "-c", "user.email=t@t.dev"];
    let commit = ["-c", "commit.gpgsign=false", "commit", "-qm", "init"];
    git(dir.path(), &[&identity[..], &commit[..]].concat());
    dir
}

fn exclude_entries(repo: &Path) -> Vec<String> {
    std::fs::read_to_string(repo.join(".git/info/exclude"))
        .unwrap_or_default()
        .lines()
        .filter(|line| !line.starts_with('#'))
        .map(String::from)
        .collect()
}

async fn create(project: &Path, dir_name: &str, branch: &str) {
    create_worktree(project.to_str().unwrap(), dir_name, "main", branch)
        .await
        .unwrap();
}

#[tokio::test]
async fn creating_worktrees_hides_their_directory_from_git_once() {
    let repo = repo_with_file("a[1]/f.txt");
    std::fs::write(repo.path().join(".git/info/exclude"), "*.log").unwrap();

    create(repo.path(), ".worktrees", "one").await;
    create(repo.path(), ".worktrees", "two").await;
    create(&repo.path().join("a[1]"), ".worktrees", "three").await;

    assert_eq!(
        exclude_entries(repo.path()),
        ["*.log", "/.worktrees/", "/a\\[1]/.worktrees/"]
    );
    assert_eq!(git(repo.path(), &["status", "--porcelain"]), "");
}

#[tokio::test]
async fn a_worktree_directory_with_tracked_files_stays_visible() {
    let repo = repo_with_file("trees/f.txt");
    create(repo.path(), "trees", "one").await;
    assert_eq!(exclude_entries(repo.path()), Vec::<String>::new());
}

#[tokio::test]
async fn an_already_ignored_worktree_directory_is_not_excluded_again() {
    let repo = repo_with_file("f.txt");
    std::fs::write(repo.path().join(".gitignore"), ".worktrees\n").unwrap();
    create(repo.path(), ".worktrees", "one").await;
    assert_eq!(exclude_entries(repo.path()), Vec::<String>::new());
}
