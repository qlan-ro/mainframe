use super::*;
use std::path::Path;
use std::process::Command;

#[tokio::test]
async fn failed_detach_preserves_worktree() {
    let dir = tempfile::tempdir().unwrap();
    let project = dir.path().join("repo");
    let worktree = dir.path().join("worktree");
    run_git(dir.path(), &["init", project.to_str().unwrap()]);
    run_git(
        &project,
        &[
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "commit",
            "--allow-empty",
            "-m",
            "initial",
        ],
    );
    run_git(
        &project,
        &[
            "worktree",
            "add",
            "-b",
            "feature",
            worktree.to_str().unwrap(),
        ],
    );
    let mut chat = test_chat("c1");
    chat.worktree_path = Some(worktree.to_str().unwrap().into());
    chat.branch_name = Some("feature".into());
    let cell = Arc::new(Mutex::new(ActiveChat::new(chat, None)));
    let harness = Harness::new(Setup::new(cell.clone()));
    harness.deps.set_project_path(project.to_str().unwrap());
    *harness.deps.store.write_failure.lock_recover() = Some("write failed".into());

    assert!(harness.disable_worktree("c1").await.is_err());
    assert!(worktree.join(".git").is_file());
    assert_eq!(
        cell.lock_recover().chat.worktree_path.as_deref(),
        worktree.to_str()
    );
}

fn run_git(cwd: &Path, args: &[&str]) {
    let output = Command::new("git")
        .current_dir(cwd)
        .args(args)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}
