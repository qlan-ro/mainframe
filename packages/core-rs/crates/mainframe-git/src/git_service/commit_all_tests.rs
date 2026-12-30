use std::path::Path;

use crate::git_exec::{GitExecError, GitTimeout};
use crate::git_service::test_support::{
    commit_listed, git, init_repo, real_service, repo_with_submodule, sh,
};
use crate::git_service::{GitExec, GitService, GitServiceError, RealGitExec};

async fn write(dir: &Path, path: &str, text: &str) {
    tokio::fs::write(dir.join(path), text).await.unwrap();
}

async fn committed_files(dir: &Path) -> String {
    git(dir, &["show", "--name-only", "--format=", "HEAD"]).await
}

#[tokio::test]
async fn commit_all_leaves_linked_worktrees_out() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["worktree", "add", "-q", "-b", "a", ".trees/a b"]).await;
    git(dir, &["worktree", "add", "-q", "-b", "c", ".trees/c"]).await;
    let svc = real_service(dir);

    write(dir, "new.ts", "x\n").await;
    write(dir, ".trees/notes.md", "y\n").await;
    commit_listed(&svc, "real work").await.unwrap();
    assert_eq!(committed_files(dir).await, ".trees/notes.md\nnew.ts");
}

#[tokio::test]
async fn commit_all_works_when_the_worktree_folder_is_ignored() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["worktree", "add", "-q", "-b", "a", ".worktrees/a"]).await;
    write(dir, ".gitignore", ".worktrees/\n").await;

    commit_listed(&real_service(dir), "ignore").await.unwrap();
    assert_eq!(committed_files(dir).await, ".gitignore");
}

#[tokio::test]
async fn commit_all_in_a_linked_worktree_commits_its_own_changes() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["worktree", "add", "-q", "-b", "a", ".worktrees/a"]).await;
    let linked = dir.join(".worktrees/a");
    write(&linked, "new.ts", "x\n").await;

    commit_listed(&real_service(&linked), "work").await.unwrap();
    assert_eq!(committed_files(&linked).await, "new.ts");
}

/// A repository on `main` with a branch `feature` that conflicts in `README.md`.
async fn conflicting_repo(dir: &Path) {
    init_repo(dir).await;
    git(dir, &["checkout", "-qb", "feature"]).await;
    write(dir, "README.md", "feature\n").await;
    git(dir, &["commit", "-qam", "feature"]).await;
    git(dir, &["checkout", "-q", "main"]).await;
    write(dir, "README.md", "main\n").await;
    git(dir, &["commit", "-qam", "main"]).await;
}

#[tokio::test]
async fn commit_all_refuses_unresolved_conflicts_and_names_the_files() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    conflicting_repo(dir).await;
    let svc = real_service(dir);

    svc.merge("feature").await.unwrap();
    let head = git(dir, &["rev-parse", "HEAD"]).await;
    let err = commit_listed(&svc, "merge").await.unwrap_err();
    assert_eq!(
        err.to_string(),
        "Some files still have conflicts: README.md. Resolve them and mark each one with `git add`, then try again."
    );
    assert_eq!(git(dir, &["rev-parse", "HEAD"]).await, head);
    assert_eq!(
        git(dir, &["status", "--porcelain"]).await,
        "UU README.md",
        "the conflict stays unstaged"
    );
}

#[tokio::test]
async fn commit_all_names_submodules_whose_own_changes_are_all_there_is() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = repo_with_submodule(tmp.path()).await;
    let svc = real_service(&dir);

    write(&dir, "lib/README.md", "edited\n").await;
    let err = commit_listed(&svc, "work").await.unwrap_err();
    assert_eq!(
        err.to_string(),
        "Nothing to commit. Uncommitted changes inside a submodule must be committed there first: lib"
    );

    write(&dir, "new.ts", "x\n").await;
    commit_listed(&svc, "work").await.unwrap();
    assert_eq!(committed_files(&dir).await, "new.ts");
}

#[tokio::test]
async fn commit_all_with_only_a_linked_worktree_has_nothing_to_commit() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    git(dir, &["worktree", "add", "-q", "-b", "a", ".worktrees/a"]).await;

    let err = commit_listed(&real_service(dir), "work").await.unwrap_err();
    assert!(matches!(err, GitServiceError::NothingToCommit), "{err}");
}

/// Every kind of entry the status list shows, read from a subdirectory.
#[tokio::test]
async fn commit_all_commits_exactly_the_listed_entries() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    init_repo(dir).await;
    sh(
        dir,
        "mkdir src logs linked
        for name in edited renamed gone staged-gone forced tool logs/kept linked/old; do echo $name > $name; done
        printf 'forced\\nlogs/\\n' > .gitignore
        git add -f . && git commit -qm files
        echo more >> edited
        echo more >> forced
        echo more >> logs/kept
        rm -r linked && ln -s src linked
        mv renamed moved && git add -N moved
        rm gone
        git rm -q staged-gone
        echo x > dropped && git add dropped && rm dropped
        echo star > 'a*.txt'
        echo in > src/new.ts
        git init -q vendor-lib && cd vendor-lib && echo v > v.txt && git add v.txt
        git -c user.name=v -c user.email=v@v -c commit.gpgsign=false commit -qm v
        cd .. && rm tool && mkdir tool && cp -R vendor-lib tool/nested",
    )
    .await;

    commit_listed(&real_service(&dir.join("src")), "work")
        .await
        .unwrap();

    let committed = git(
        dir,
        &["show", "--no-renames", "--name-status", "--format=", "HEAD"],
    )
    .await;
    assert_eq!(
        committed,
        "A\ta*.txt\nM\tedited\nM\tforced\nD\tgone\nA\tlinked\nD\tlinked/old\nM\tlogs/kept\nA\tmoved\nD\trenamed\nA\tsrc/new.ts\nD\tstaged-gone\nD\ttool"
    );
    assert_eq!(
        git(dir, &["status", "--porcelain"]).await,
        "?? tool/\n?? vendor-lib/"
    );
}

/// Real git, with another session running a script right before the staging.
struct ChangedMeanwhile(&'static str);

impl GitExec for ChangedMeanwhile {
    async fn exec(
        &self,
        args: &[String],
        cwd: &str,
        timeout: GitTimeout,
        input: Option<Vec<u8>>,
    ) -> Result<String, GitExecError> {
        if args.iter().any(|arg| arg == "update-index") {
            sh(Path::new(cwd), self.0).await;
        }
        RealGitExec.exec(args, cwd, timeout, input).await
    }
}

#[tokio::test]
async fn commit_all_refuses_what_changed_while_it_was_staging() {
    for (script, then_committed) in [
        ("echo x > other.ts; git add other.ts", "new.ts\nother.ts"),
        ("echo y > new.ts", "new.ts"),
    ] {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        init_repo(dir).await;
        write(dir, "new.ts", "x\n").await;
        let path = dir.to_string_lossy().into_owned();
        let svc = GitService::with_exec(path, ChangedMeanwhile(script));
        let head = git(dir, &["rev-parse", "HEAD"]).await;

        let listed = svc.working_tree().await.unwrap().tree_state;
        let err = svc.commit_all("work", &listed).await.expect_err(script);
        assert!(matches!(err, GitServiceError::TreeChanged), "{err}");
        assert_eq!(git(dir, &["rev-parse", "HEAD"]).await, head, "{script}");

        commit_listed(&real_service(dir), "work").await.unwrap();
        assert_eq!(committed_files(dir).await, then_committed);
        assert_eq!(git(dir, &["status", "--porcelain"]).await, "");
    }
}

/// `git am` keeps its state where a rebase does, but a commit is how a person
/// finishes a patch that did not apply.
#[tokio::test]
async fn commit_all_works_while_git_am_is_stopped() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    conflicting_repo(dir).await;
    sh(
        dir,
        "git format-patch -1 --stdout feature > .git/feature.patch
        ! git am -q .git/feature.patch
        test -d .git/rebase-apply
        echo by-hand > README.md",
    )
    .await;

    commit_listed(&real_service(dir), "patch").await.unwrap();
    assert_eq!(committed_files(dir).await, "README.md");
}
