use std::path::Path;

use mainframe_types::git::RebaseResult;

use crate::git_service::test_support::{git, init_repo, real_service, sh};
use crate::git_service::{GitService, GitServiceError};

/// `feat`, whose commits `#1 one`, `#1 two` and `#1 three` each add a line to
/// their own file, stopped on a rebase onto `main`, which already has another `one`.
async fn stopped_rebase(dir: &Path) -> GitService {
    init_repo(dir).await;
    sh(
        dir,
        "git config core.editor false
        git checkout -q -b feat
        for name in one two three; do
            echo feat > $name.txt; git add $name.txt
            git commit -q --author \"$name <$name@x>\" -m \"#1 $name\" -m \"Body of $name.\n# end\"
        done
        git checkout -q main
        echo main > one.txt; git add one.txt; git commit -qm 'main one'",
    )
    .await;
    let svc = real_service(dir);
    git(dir, &["checkout", "-q", "feat"]).await;
    svc.rebase("main").await.unwrap();
    svc
}

async fn continue_listed(svc: &GitService) -> Result<RebaseResult, GitServiceError> {
    let tree = svc.working_tree().await.unwrap();
    svc.continue_rebase(&tree.tree_state).await
}

async fn log(dir: &Path) -> String {
    git(dir, &["log", "--reverse", "--format=%an: %B", "main..feat"]).await
}

#[tokio::test]
async fn a_stopped_rebase_refuses_a_commit_and_continues_to_the_end() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let svc = stopped_rebase(dir).await;
    let err = continue_listed(&svc).await.unwrap_err();
    assert!(
        matches!(&err, GitServiceError::UnresolvedConflicts(files) if files == &["one.txt"]),
        "{err}"
    );
    sh(
        dir,
        "echo both > one.txt; git add one.txt; echo extra > extra.txt",
    )
    .await;
    let stopped_at = git(dir, &["rev-parse", "HEAD"]).await;

    let listed = svc.working_tree().await.unwrap().tree_state;
    let err = svc.commit_all("work", &listed).await.unwrap_err();
    assert_eq!(
        err.to_string(),
        "A rebase is in progress. Continue it instead of committing."
    );
    assert_eq!(git(dir, &["rev-parse", "HEAD"]).await, stopped_at);
    assert_eq!(
        git(dir, &["diff", "--cached", "--name-only"]).await,
        "one.txt"
    );

    assert_eq!(
        svc.continue_rebase(&listed).await.unwrap(),
        RebaseResult::Success
    );
    assert_eq!(git(dir, &["symbolic-ref", "HEAD"]).await, "refs/heads/feat");
    assert_eq!(
        log(dir).await,
        "one: #1 one\n\nBody of one.\n# end\n\ntwo: #1 two\n\nBody of two.\n# end\n\nthree: #1 three\n\nBody of three.\n# end"
    );
    assert_eq!(
        git(dir, &["show", "--name-only", "--format=", "feat~2"]).await,
        "extra.txt\none.txt"
    );
    let err = continue_listed(&svc).await.unwrap_err();
    assert_eq!(err.to_string(), "No rebase is in progress.");
}

#[tokio::test]
async fn continue_rebase_reports_the_next_conflict() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let svc = stopped_rebase(dir).await;
    // An extra file in the first step makes the third one conflict.
    sh(
        dir,
        "echo feat > one.txt; git add one.txt; echo early > three.txt",
    )
    .await;

    let RebaseResult::Conflict { conflicts, .. } = continue_listed(&svc).await.unwrap() else {
        panic!("expected conflict");
    };
    assert_eq!(conflicts, ["three.txt"]);

    sh(dir, "echo feat > three.txt; git add three.txt").await;
    assert_eq!(continue_listed(&svc).await.unwrap(), RebaseResult::Success);
    assert_eq!(git(dir, &["show", "feat:three.txt"]).await, "feat");
}

#[tokio::test]
async fn continue_rebase_is_refused_when_the_files_changed() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let svc = stopped_rebase(dir).await;
    sh(dir, "echo both > one.txt; git add one.txt").await;
    let listed = svc.working_tree().await.unwrap().tree_state;
    sh(dir, "echo later > later.txt").await;
    let stopped_at = git(dir, &["rev-parse", "HEAD"]).await;

    let err = svc.continue_rebase(&listed).await.unwrap_err();

    assert!(matches!(err, GitServiceError::TreeChanged), "{err}");
    assert_eq!(git(dir, &["rev-parse", "HEAD"]).await, stopped_at);
    assert_eq!(
        git(dir, &["diff", "--cached", "--name-only"]).await,
        "one.txt"
    );
}

#[tokio::test]
async fn a_stop_without_a_conflict_is_an_error() {
    for (next_step, expected) in [
        ("break", "The rebase stopped before it finished"),
        ("exec false", "execution failed: false"),
    ] {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        init_repo(dir).await;
        let editor = format!("sequence.editor=printf 'break\\n{next_step}\\n' >");
        git(dir, &["-c", &editor, "rebase", "-i", "HEAD"]).await;

        let err = continue_listed(&real_service(dir)).await.unwrap_err();
        assert!(err.to_string().contains(expected), "{next_step}: {err}");
    }
}

/// Runs `script` on a fresh `feat` branch until its rebase onto `main` stops
/// on a conflict in `README.md`, and resolves it.
async fn resolved_stop(dir: &Path, script: &str) -> GitService {
    init_repo(dir).await;
    sh(dir, "git checkout -q -b feat").await;
    sh(dir, script).await;
    sh(dir, "echo resolved > README.md; git add README.md").await;
    real_service(dir)
}

/// `rebase --rebase-merges` stops on a merge with both operations' files present.
#[tokio::test]
async fn a_merge_stopped_inside_a_rebase_is_continued_as_a_rebase() {
    for (resolution, ours) in [("mixed", "feat"), ("our side", "resolved")] {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let script = format!(
            "git checkout -q -b side
            echo side > README.md; git commit -qam side
            git checkout -q feat
            echo {ours} > README.md; git commit -qam feat
            ! git merge -q side
            echo merged > README.md
            git commit -qa --author 'joiner <j@x>' -m '#123 join side'
            git checkout -q main
            git commit -q --allow-empty -m later
            git checkout -q feat
            ! git rebase -q --rebase-merges main
            test -f .git/MERGE_HEAD"
        );
        let svc = resolved_stop(dir, &script).await;

        let listed = svc.working_tree().await.unwrap().tree_state;
        let err = svc.commit_all("work", &listed).await.unwrap_err();
        assert!(matches!(err, GitServiceError::RebaseInProgress), "{err}");
        let result = continue_listed(&svc).await;
        assert!(
            matches!(result, Ok(RebaseResult::Success)),
            "{resolution}: {result:?}"
        );
        assert_eq!(
            git(dir, &["log", "-1", "--merges", "--format=%an: %s", "feat"]).await,
            "joiner: #123 join side",
            "{resolution}"
        );
        assert_eq!(git(dir, &["show", "feat:README.md"]).await, "resolved");
    }
}

#[tokio::test]
async fn a_stopped_fixup_still_joins_the_commit_it_fixes() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let svc = resolved_stop(
        dir,
        "echo one > one.txt; git add one.txt; git commit -qm one
        echo between > README.md; git commit -qam between
        echo fix > README.md; git commit -qam 'fixup! one'
        ! git -c sequence.editor=true rebase -q -i --autosquash main",
    )
    .await;

    let RebaseResult::Conflict { conflicts, .. } = continue_listed(&svc).await.unwrap() else {
        panic!("expected conflict");
    };
    assert_eq!(conflicts, ["README.md"]);
    assert_eq!(git(dir, &["log", "--format=%s", "main..HEAD"]).await, "one");
}
