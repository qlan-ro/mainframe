use super::super::test_support::{git, init_repo, real_service, sh};

#[tokio::test]
async fn reads_the_changes_and_the_last_messages_but_no_secret_or_huge_file() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    sh(
        dir,
        "echo one > a.txt; echo KEY=old > .env; echo x > big.txt; mkdir sub; echo s > sub/b.txt",
    )
    .await;
    git(dir, &["add", "-A"]).await;
    git(dir, &["commit", "-m", "feat(a): first", "-m", "Its body."]).await;
    sh(dir, "echo two > a.txt; echo KEY=hunter2 > .env; seq 1 900 > big.txt; echo t > sub/b.txt; echo new > new.txt").await;

    let material = real_service(&dir.join("sub"))
        .commit_material()
        .await
        .unwrap();
    assert_eq!(material.messages[0], "feat(a): first\n\nIts body.");
    for file in [
        "M a.txt",
        "M .env",
        "M big.txt",
        "M sub/b.txt",
        "?? new.txt",
    ] {
        assert!(
            material.files.iter().any(|line| line == file),
            "{file}: {:?}",
            material.files
        );
    }
    assert!(material.patch.contains("+two") && material.patch.contains("+t\n"));
    assert!(!material.patch.contains("hunter2") && !material.patch.contains("+899"));
}

#[tokio::test]
async fn a_repository_without_commits_has_only_its_files() {
    let tmp = tempfile::tempdir().unwrap();
    git(tmp.path(), &["init"]).await;
    sh(tmp.path(), "echo one > a.txt").await;
    let material = real_service(tmp.path()).commit_material().await.unwrap();
    assert_eq!(material.files, ["?? a.txt"]);
    assert_eq!((material.messages.len(), material.patch.as_str()), (0, ""));
}
