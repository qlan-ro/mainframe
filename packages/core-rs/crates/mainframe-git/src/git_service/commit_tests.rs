use mainframe_types::git::WorkingStatFile;

use crate::git_parse::parse_status_buckets;
use crate::git_service::GitServiceError;
use crate::git_service::test_support::{commit_listed, git, init_repo, real_service};

#[tokio::test]
async fn commit_all_includes_untracked_files() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);

    tokio::fs::write(dir.join("untracked.ts"), "const y = 2;\n")
        .await
        .unwrap();
    commit_listed(&svc, "feat: commit untracked").await.unwrap();

    let log = git(dir, &["show", "--name-only", "--format=", "HEAD"]).await;
    assert!(log.contains("untracked.ts"));
}

#[tokio::test]
async fn commit_all_includes_deleted_files() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);

    tokio::fs::write(dir.join("to-delete.ts"), "const z = 3;\n")
        .await
        .unwrap();
    git(dir, &["add", "to-delete.ts"]).await;
    git(dir, &["commit", "-m", "add to-delete"]).await;

    tokio::fs::remove_file(dir.join("to-delete.ts"))
        .await
        .unwrap();
    commit_listed(&svc, "chore: remove to-delete")
        .await
        .unwrap();

    let log = git(dir, &["show", "--name-status", "--format=", "HEAD"]).await;
    assert!(log.contains('D') && log.contains("to-delete.ts"));
}

#[tokio::test]
async fn commit_all_fails_when_nothing_to_commit() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);
    let err = commit_listed(&svc, "empty commit").await.unwrap_err();
    assert!(matches!(err, GitServiceError::NothingToCommit));
    assert_eq!(err.to_string(), "Nothing to commit");
}

#[tokio::test]
async fn working_stat_empty_when_clean() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);
    let result = svc.working_stat().await.unwrap();
    assert_eq!(result.files, Vec::<WorkingStatFile>::new());
    assert_eq!(result.total_additions, 0);
    assert_eq!(result.total_deletions, 0);
}

#[tokio::test]
async fn working_stat_counts_modified_tracked() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);

    tokio::fs::write(dir.join("README.md"), "# Updated\nline2\nline3\n")
        .await
        .unwrap();
    let result = svc.working_stat().await.unwrap();
    let entry = result.files.iter().find(|f| f.path == "README.md").unwrap();
    assert!(entry.additions > 0);
    assert!(result.total_additions > 0);
}

#[tokio::test]
async fn working_stat_counts_untracked_in_subdir() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);

    tokio::fs::create_dir_all(dir.join("src")).await.unwrap();
    tokio::fs::write(dir.join("src").join("index.ts"), "export {};\n")
        .await
        .unwrap();
    let result = svc.working_stat().await.unwrap();
    let entry = result
        .files
        .iter()
        .find(|f| f.path == "src/index.ts")
        .unwrap();
    assert_eq!(entry.additions, 1);
}

#[tokio::test]
async fn working_stat_counts_deletions() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);

    tokio::fs::write(dir.join("README.md"), "").await.unwrap();
    let result = svc.working_stat().await.unwrap();
    let entry = result.files.iter().find(|f| f.path == "README.md").unwrap();
    assert!(entry.deletions >= 1);
    assert!(result.total_deletions >= 1);
}

#[tokio::test]
async fn working_stat_binary_files_zero() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);

    tokio::fs::write(dir.join("data.bin"), [0x00u8, 0x01, 0x02, 0x03])
        .await
        .unwrap();
    let result = svc.working_stat().await.unwrap();
    let entry = result.files.iter().find(|f| f.path == "data.bin").unwrap();
    assert_eq!(entry.additions, 0);
    assert_eq!(entry.deletions, 0);
}

#[tokio::test]
async fn working_stat_totals_across_files() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);

    tokio::fs::write(dir.join("a.ts"), "const a = 1;\nconst b = 2;\n")
        .await
        .unwrap();
    tokio::fs::write(dir.join("b.ts"), "const c = 3;\n")
        .await
        .unwrap();
    let result = svc.working_stat().await.unwrap();
    let a_entry = result.files.iter().find(|f| f.path == "a.ts").unwrap();
    let b_entry = result.files.iter().find(|f| f.path == "b.ts").unwrap();
    assert_eq!(a_entry.additions, 2);
    assert_eq!(b_entry.additions, 1);
    assert!(result.total_additions >= 3);
    assert!(result.files.len() >= 2);
}

#[tokio::test]
async fn working_stat_reports_spaced_paths_verbatim() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    tokio::fs::write(dir.join("old name.ts"), "const a = 1;\n")
        .await
        .unwrap();
    git(dir, &["add", "old name.ts"]).await;
    git(dir, &["commit", "-m", "add spaced file"]).await;
    let svc = real_service(dir);

    git(dir, &["mv", "old name.ts", "new name.ts"]).await;
    tokio::fs::write(dir.join("README.md"), "# Test\nmore\n")
        .await
        .unwrap();
    tokio::fs::write(dir.join("my notes.md"), "one\ntwo\nthree\n")
        .await
        .unwrap();

    let result = svc.working_stat().await.unwrap();
    let mut files: Vec<(String, i64, i64)> = result
        .files
        .iter()
        .map(|f| (f.path.clone(), f.additions, f.deletions))
        .collect();
    files.sort();
    assert_eq!(
        files,
        vec![
            ("README.md".to_string(), 1, 0),
            ("my notes.md".to_string(), 3, 0),
            ("new name.ts".to_string(), 0, 0),
        ]
    );
}

#[tokio::test]
async fn status_raw_buckets_spaced_paths_unquoted() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    let svc = real_service(dir);

    tokio::fs::write(dir.join("staged file.ts"), "x\n")
        .await
        .unwrap();
    git(dir, &["add", "staged file.ts"]).await;
    tokio::fs::write(dir.join("draft notes.md"), "y\n")
        .await
        .unwrap();

    let buckets = parse_status_buckets(&svc.status_raw().await.unwrap());
    assert_eq!(buckets.staged, vec!["staged file.ts".to_string()]);
    assert_eq!(buckets.untracked, vec!["draft notes.md".to_string()]);

    // A path read back from status must be stageable as-is.
    svc.stage(&buckets.untracked).await.unwrap();
    let after = parse_status_buckets(&svc.status_raw().await.unwrap());
    assert_eq!(
        after.staged,
        vec!["draft notes.md".to_string(), "staged file.ts".to_string()]
    );
}

#[tokio::test]
async fn working_stat_counts_new_files_before_the_first_commit() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    git(dir, &["init", "-b", "main"]).await;
    tokio::fs::write(dir.join("staged.ts"), "a\nb\n")
        .await
        .unwrap();
    git(dir, &["add", "staged.ts"]).await;
    tokio::fs::write(dir.join("untracked.ts"), "c\n")
        .await
        .unwrap();

    let result = real_service(dir).working_stat().await.unwrap();
    let files: Vec<(&str, i64)> = result
        .files
        .iter()
        .map(|f| (f.path.as_str(), f.additions))
        .collect();
    assert_eq!(files, [("staged.ts", 2), ("untracked.ts", 1)]);
    assert_eq!(result.total_additions, 3);
}
