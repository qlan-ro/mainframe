use std::path::Path;

use mainframe_types::git::{ActiveOperation, ConflictFile, MergeResult, RebaseResult};

use crate::git_exec::GitTimeout;
use crate::git_service::AbortResult;
use crate::git_service::test_support::{failed, git, init_repo, ran, real_service, service};

#[tokio::test]
async fn merge_reports_the_diffstat_of_a_clean_merge() {
    let (svc, calls) = service(|_i, _args| {
        Ok("Auto-merging a.rs\nMerge made by the 'ort' strategy.\n 3 files changed, 10 insertions(+), 2 deletions(-)\n".to_string())
    });
    let MergeResult::Success { summary } = svc.merge("feat/foo").await.unwrap() else {
        panic!("expected success");
    };
    assert_eq!(
        (summary.commits, summary.insertions, summary.deletions),
        (1, 10, 2)
    );
    assert!(ran(
        &calls,
        &["merge", "--end-of-options", "feat/foo"],
        GitTimeout::Unbounded
    ));
}

#[tokio::test]
async fn merge_failure_without_conflicts_is_an_error() {
    let (svc, _calls) = service(|_i, args| match args[0].as_str() {
        "merge" => Err(failed("merge: feat/foo - not something we can merge")),
        _ => Ok(String::new()),
    });
    let err = svc.merge("feat/foo").await.unwrap_err();
    assert!(err.to_string().contains("not something we can merge"));
}

#[tokio::test]
async fn abort_returns_false_when_no_merge_or_rebase() {
    let tmp = tempfile::tempdir().unwrap();
    init_repo(tmp.path()).await;
    let result = real_service(tmp.path()).abort().await.unwrap();
    assert_eq!(result, AbortResult { aborted: false });
}

/// A repository on `main` whose `feature` branch edits the same line of
/// `README.md`, so merging or rebasing either onto the other conflicts.
async fn diverged_repo(dir: &Path) {
    init_repo(dir).await;
    git(dir, &["commit", "--allow-empty", "-m", "second"]).await;
    git(dir, &["checkout", "-q", "-b", "feature"]).await;
    tokio::fs::write(dir.join("README.md"), "feature\n")
        .await
        .unwrap();
    git(dir, &["commit", "-qam", "feature"]).await;
    git(dir, &["checkout", "-q", "main"]).await;
    tokio::fs::write(dir.join("README.md"), "main\n")
        .await
        .unwrap();
    git(dir, &["commit", "-qam", "main"]).await;
}

#[tokio::test]
async fn merge_conflict_is_reported_and_abortable_in_a_real_repo() {
    let tmp = tempfile::tempdir().unwrap();
    diverged_repo(tmp.path()).await;
    let svc = real_service(tmp.path());

    let MergeResult::Conflict { conflicts, .. } = svc.merge("feature").await.unwrap() else {
        panic!("expected conflict");
    };
    assert_eq!(conflicts, vec!["README.md"]);
    assert_eq!(
        svc.branches().await.unwrap().active_operation,
        Some(ActiveOperation::Merge)
    );

    assert_eq!(svc.abort().await.unwrap(), AbortResult { aborted: true });
    assert_eq!(svc.branches().await.unwrap().active_operation, None);
    assert_eq!(
        tokio::fs::read_to_string(tmp.path().join("README.md"))
            .await
            .unwrap(),
        "main\n"
    );
}

#[tokio::test]
async fn rebase_conflict_is_reported_and_abortable_in_a_real_repo() {
    let tmp = tempfile::tempdir().unwrap();
    diverged_repo(tmp.path()).await;
    let svc = real_service(tmp.path());

    let RebaseResult::Conflict { conflicts, .. } = svc.rebase("feature").await.unwrap() else {
        panic!("expected conflict");
    };
    assert_eq!(conflicts, vec!["README.md"]);
    assert_eq!(
        svc.branches().await.unwrap().active_operation,
        Some(ActiveOperation::Rebase)
    );

    assert_eq!(svc.abort().await.unwrap(), AbortResult { aborted: true });
    assert_eq!(svc.branches().await.unwrap().active_operation, None);
}

#[tokio::test]
async fn abort_reports_why_git_refused_and_leaves_the_merge_active() {
    let tmp = tempfile::tempdir().unwrap();
    diverged_repo(tmp.path()).await;
    let svc = real_service(tmp.path());
    svc.merge("feature").await.unwrap();
    // Another git process holding the index lock.
    let lock = tmp.path().join(".git/index.lock");
    tokio::fs::write(&lock, "").await.unwrap();

    let err = svc.abort().await.unwrap_err();
    assert!(err.to_string().contains("index.lock"), "{err}");
    assert_eq!(
        svc.branches().await.unwrap().active_operation,
        Some(ActiveOperation::Merge)
    );
}

fn conflicts(files: &[(&str, &str)]) -> Vec<ConflictFile> {
    files
        .iter()
        .map(|(path, status)| ConflictFile {
            path: (*path).into(),
            status: (*status).into(),
        })
        .collect()
}

#[tokio::test]
async fn preview_says_on_which_side_a_file_was_deleted_as_the_real_merge_does() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    diverged_repo(dir).await;
    let write = async |name: &str, text: &str| {
        tokio::fs::write(dir.join(name), text).await.unwrap();
    };
    git(dir, &["checkout", "-b", "ours"]).await;
    write("deleted here.txt", "base\n").await;
    write("deleted there.txt", "base\n").await;
    git(dir, &["add", "."]).await;
    git(dir, &["commit", "-m", "two files"]).await;
    git(dir, &["checkout", "-b", "theirs"]).await;
    git(dir, &["rm", "deleted there.txt"]).await;
    write("deleted here.txt", "changed\n").await;
    git(dir, &["commit", "-am", "theirs"]).await;
    git(dir, &["checkout", "ours"]).await;
    git(dir, &["rm", "deleted here.txt"]).await;
    write("deleted there.txt", "changed\n").await;
    git(dir, &["commit", "-am", "ours"]).await;

    let svc = real_service(dir);
    assert_eq!(
        svc.preview_merge("theirs").await.unwrap(),
        conflicts(&[("deleted here.txt", "DU"), ("deleted there.txt", "UD")])
    );
    svc.merge("theirs").await.unwrap();
    let status = git(dir, &["status", "--porcelain"]).await;
    assert_eq!(
        status.lines().collect::<Vec<_>>(),
        ["DU \"deleted here.txt\"", "UD \"deleted there.txt\""]
    );
}

#[tokio::test]
async fn preview_preserves_dirty_files_index_and_stash_on_conflict_and_failure() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    diverged_repo(dir).await;
    let svc = real_service(dir);
    tokio::fs::write(dir.join("README.md"), "stashed")
        .await
        .unwrap();
    git(dir, &["stash", "push"]).await;
    tokio::fs::write(dir.join("README.md"), "staged")
        .await
        .unwrap();
    git(dir, &["add", "README.md"]).await;
    tokio::fs::write(dir.join("README.md"), "edited")
        .await
        .unwrap();
    let index = tokio::fs::read(dir.join(".git/index")).await.unwrap();
    let refs = git(dir, &["show-ref"]).await;
    assert_eq!(svc.preview_merge("main").await.unwrap(), conflicts(&[]));
    assert_eq!(
        svc.preview_merge("feature").await.unwrap(),
        conflicts(&[("README.md", "UU")])
    );
    let unrelated = git(dir, &["commit-tree", "HEAD^{tree}", "-m", "unrelated"]).await;
    assert!(svc.preview_merge(unrelated.trim()).await.is_err());
    assert_eq!(
        tokio::fs::read(dir.join(".git/index")).await.unwrap(),
        index
    );
    assert_eq!(git(dir, &["show-ref"]).await, refs);
    assert_eq!(
        tokio::fs::read_to_string(dir.join("README.md"))
            .await
            .unwrap(),
        "edited"
    );
}

/// A changelog that keeps both sides, and a clone that has only the newest commits.
#[tokio::test]
async fn preview_agrees_with_the_real_merge_on_attributes_and_in_a_shallow_clone() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("repo");
    tokio::fs::create_dir(&dir).await.unwrap();
    diverged_repo(&dir).await;
    let svc = real_service(&dir);
    assert_eq!(
        svc.preview_merge("feature").await.unwrap(),
        conflicts(&[("README.md", "UU")])
    );

    let clone = tmp.path().join("shallow");
    let source = format!("file://{}", dir.display());
    let clone_path = clone.to_string_lossy();
    let args = ["clone", "--depth=2", "--no-single-branch"];
    git(tmp.path(), &[&args[..], &[&source, &clone_path]].concat()).await;
    assert_eq!(
        real_service(&clone)
            .preview_merge("origin/feature")
            .await
            .unwrap(),
        conflicts(&[("README.md", "UU")])
    );

    tokio::fs::write(dir.join(".gitattributes"), "README.md merge=union\n")
        .await
        .unwrap();
    git(&dir, &["add", ".gitattributes"]).await;
    git(&dir, &["commit", "-m", "keep both sides"]).await;
    assert_eq!(svc.preview_merge("feature").await.unwrap(), conflicts(&[]));
    assert!(matches!(
        svc.merge("feature").await.unwrap(),
        MergeResult::Success { .. }
    ));
}

#[tokio::test]
async fn an_unfinished_merge_or_rebase_names_both_branches() {
    let tmp = tempfile::tempdir().unwrap();
    diverged_repo(tmp.path()).await;
    let svc = real_service(tmp.path());
    let names = async || {
        let branches = svc.branches().await.unwrap().operation_branches;
        branches.map(|named| (named.from, named.into))
    };
    let pair = |from: &str, into: &str| Some((from.to_string(), into.to_string()));
    assert_eq!(names().await, None);

    svc.merge("feature").await.unwrap();
    assert_eq!(names().await, pair("feature", "main"));
    tokio::fs::write(tmp.path().join(".git/MERGE_MSG"), "My words")
        .await
        .unwrap();
    assert_eq!(names().await, pair("feature", "main"));
    svc.abort().await.unwrap();

    svc.rebase("feature").await.unwrap();
    assert_eq!(names().await, pair("main", "feature"));
}
