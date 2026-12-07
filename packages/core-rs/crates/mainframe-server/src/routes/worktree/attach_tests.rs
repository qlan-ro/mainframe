use super::*;
use mainframe_git::{GitTimeout, exec_git};

async fn git(path: &str, args: &[&str]) {
    exec_git(args, path, GitTimeout::Default).await.unwrap();
}

#[tokio::test]
async fn attachment_requires_the_checked_out_branch_of_a_linked_worktree() {
    let dir = tempfile::tempdir().unwrap();
    let repo = dir.path().join("repo");
    let linked = dir.path().join("linked");
    std::fs::create_dir(&repo).unwrap();
    let root = repo.to_str().unwrap();
    let path = linked.to_str().unwrap();
    git(root, &["init", "-b", "main"]).await;
    git(
        root,
        &[
            "-c",
            "user.name=Test",
            "-c",
            "user.email=test@example.com",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "--allow-empty",
            "-m",
            "init",
        ],
    )
    .await;
    git(root, &["worktree", "add", "-b", "linked", path]).await;

    let canonical = std::fs::canonicalize(&linked).unwrap();
    assert_eq!(
        validate_attachment("chat", root, path, "linked")
            .await
            .unwrap(),
        canonical.to_str().unwrap(),
    );
    assert_eq!(
        validate_attachment("chat", root, path, "main").await,
        Err(StatusCode::BAD_REQUEST),
    );
}
