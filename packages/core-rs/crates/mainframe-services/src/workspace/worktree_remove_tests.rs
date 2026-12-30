use super::*;
use crate::workspace::{BranchAt, branch_tip};
use std::time::Duration;

async fn tip(repo: &str, branch: &str) -> String {
    branch_tip(repo, branch).await.unwrap()
}

fn at<'a>(name: &'a str, tip: &'a str) -> Option<BranchAt<'a>> {
    Some(BranchAt { name, tip })
}

/// A linked worktree goes with its branch. One whose git metadata was pruned is
/// no longer verifiably this repository's, so git's refusal stands and nothing goes.
#[tokio::test]
async fn removes_linked_worktrees_and_keeps_unverifiable_ones() {
    let dir = repo_with_commit().await;
    let repo = dir.path().to_str().unwrap();
    let (live, pruned) = (dir.path().join("wt"), dir.path().join("pruned"));
    add_linked(repo, &live, "feat/x").await;
    add_linked(repo, &pruned, "feat/y").await;
    std::fs::remove_dir_all(dir.path().join(".git/worktrees/pruned")).unwrap();

    let (x, y) = (tip(repo, "feat/x").await, tip(repo, "feat/y").await);
    let removed = remove_worktree(repo, live.to_str().unwrap(), at("feat/x", &x), false).await;
    assert_eq!(removed.unwrap(), WorktreeRemoval::Removed);
    assert!(!live.exists());
    assert!(!branch_exists(repo, "feat/x").await);

    let refused = remove_worktree(repo, pruned.to_str().unwrap(), at("feat/y", &y), false).await;
    assert!(refused.is_err());
    assert!(pruned.join(".git").is_file());
    assert!(branch_exists(repo, "feat/y").await);
}

/// The paused clock runs out any deadline while git still works.
#[tokio::test]
async fn a_slow_removal_is_never_cut_off_by_a_deadline() {
    let dir = repo_with_commit().await;
    let repo = dir.path().to_str().unwrap();
    let wt = dir.path().join("wt");
    add_linked(repo, &wt, "feat/x").await;
    tokio::time::pause();

    let removed = remove_worktree(repo, wt.to_str().unwrap(), None, false).await;

    assert_eq!(removed.unwrap(), WorktreeRemoval::Removed);
    assert!(!wt.exists());
}

/// A client that disconnects drops the request that runs the removal.
#[tokio::test]
async fn a_removal_finishes_after_its_caller_is_dropped() {
    let dir = repo_with_commit().await;
    let repo = dir.path().to_str().unwrap();
    let wt = dir.path().join("wt");
    add_linked(repo, &wt, "feat/x").await;
    let remove = ["worktree", "remove", "--", wt.to_str().unwrap()];

    let caller = tokio::time::timeout(Duration::ZERO, run_worktree_remove(&remove, repo)).await;
    assert!(
        caller.is_err(),
        "the caller was dropped before git finished"
    );

    let gone = async {
        while wt.exists() {
            tokio::task::yield_now().await;
        }
    };
    let finished = tokio::time::timeout(Duration::from_secs(10), gone).await;
    assert!(finished.is_ok(), "the worktree is still there");
}

/// A locked worktree survives a single force and reports it; unlocking removes it.
#[tokio::test]
async fn a_locked_worktree_needs_unlock_and_reports_the_refusal() {
    let dir = repo_with_commit().await;
    let repo = dir.path().to_str().unwrap();
    let locked = dir.path().join("locked");
    add_linked(repo, &locked, "feat/l").await;
    run_git(repo, &["worktree", "lock", locked.to_str().unwrap()]).await;
    let path = locked.to_str().unwrap();
    let l = tip(repo, "feat/l").await;

    assert!(
        remove_worktree(repo, path, at("feat/l", &l), false)
            .await
            .is_err()
    );
    assert!(locked.exists());
    assert!(branch_exists(repo, "feat/l").await);

    remove_worktree(repo, path, at("feat/l", &l), true)
        .await
        .unwrap();
    assert!(!locked.exists());
    assert!(!branch_exists(repo, "feat/l").await);
}

/// The main checkout, a plain directory and an ancestor of the project are
/// never deleted, and neither is the branch.
#[tokio::test]
async fn keeps_paths_that_are_not_linked_worktrees() {
    let parent = tempfile::tempdir().unwrap();
    std::fs::write(parent.path().join("notes.txt"), "mine").unwrap();
    let repo_dir = parent.path().join("repo");
    std::fs::create_dir(&repo_dir).unwrap();
    let repo = repo_dir.to_str().unwrap();
    init_repo(repo).await;
    run_git(repo, &["branch", "keep"]).await;
    let keep = tip(repo, "keep").await;
    let other = tempfile::tempdir().unwrap();
    std::fs::write(other.path().join("notes.txt"), "mine").unwrap();

    for (name, target) in [
        ("main checkout", repo_dir.as_path()),
        ("plain dir", other.path()),
        ("ancestor", parent.path()),
    ] {
        let result = remove_worktree(repo, target.to_str().unwrap(), at("keep", &keep), true).await;
        assert!(result.is_err(), "{name}: refusal reported");
        assert!(repo_dir.join(".git").is_dir(), "{name}: main checkout kept");
        assert!(branch_exists(repo, "keep").await, "{name}: branch kept");
    }
    assert!(other.path().join("notes.txt").exists());
    assert!(parent.path().join("notes.txt").exists());
}

/// A forced delete reviewed one branch commit. A branch that moved since, or
/// that another checkout has, is rebasing or is bisecting, outlives the worktree.
#[tokio::test]
async fn a_forced_delete_keeps_a_branch_that_moved_or_another_checkout_holds() {
    for case in ["moved", "checked out", "rebasing", "bisecting"] {
        let dir = repo_with_commit().await;
        let repo = dir.path().to_str().unwrap();
        let wt = dir.path().join("wt");
        add_linked(repo, &wt, "feat/m").await;
        let reviewed = tip(repo, "feat/m").await;
        let path = wt.to_str().unwrap();
        if case == "moved" {
            run_git(path, &["commit", "-q", "--allow-empty", "-m", "late"]).await;
        } else {
            run_git(path, &["switch", "-q", "--detach"]).await;
            hold_elsewhere(dir.path(), case).await;
        }

        let removal = remove_worktree(repo, path, at("feat/m", &reviewed), false).await;

        assert_eq!(removal.unwrap(), WorktreeRemoval::BranchKept, "{case}");
        assert!(!wt.exists(), "{case}");
        assert!(
            branch_exists(repo, "feat/m").await,
            "{case}: branch deleted"
        );
    }
}

/// Checks `feat/m` out in a second worktree, then leaves it detached mid-rebase or mid-bisect.
async fn hold_elsewhere(root: &Path, how: &str) {
    let other = root.join("other");
    let (repo, other_path) = (root.to_str().unwrap(), other.to_str().unwrap());
    run_git(repo, &["worktree", "add", "-q", other_path, "feat/m"]).await;
    if how == "checked out" {
        return;
    }
    if how == "bisecting" {
        run_git(other_path, &["bisect", "start"]).await;
        run_git(other_path, &["switch", "-q", "--detach"]).await;
    } else if how == "rebasing" {
        let editor = root.join("pause.sh");
        let script =
            "#!/bin/sh\nprintf 'break\\n' | cat - \"$1\" > \"$1.t\" && mv \"$1.t\" \"$1\"\n";
        std::fs::write(&editor, script).unwrap();
        let rebase = tokio::process::Command::new("sh")
            .args(["-c", "GIT_SEQUENCE_EDITOR=\"sh $0\" git rebase -i HEAD"])
            .arg(&editor)
            .current_dir(&other)
            .output()
            .await
            .unwrap();
        assert!(rebase.status.success(), "{rebase:?}");
    }
    let on_branch = tokio::process::Command::new("git")
        .args(["symbolic-ref", "-q", "HEAD"])
        .current_dir(&other)
        .status()
        .await
        .unwrap();
    assert!(
        !on_branch.success(),
        "{how}: the other checkout is not detached"
    );
}

/// A branch swapped for a symbolic ref to another branch at the reviewed
/// commit is deleted as that ref, never through it.
#[tokio::test]
async fn a_forced_delete_never_deletes_the_branch_a_symbolic_ref_points_at() {
    let dir = repo_with_commit().await;
    let repo = dir.path().to_str().unwrap();
    let wt = dir.path().join("wt");
    add_linked(repo, &wt, "feat/s").await;
    let reviewed = tip(repo, "feat/s").await;
    let path = wt.to_str().unwrap();
    run_git(path, &["switch", "-q", "--detach"]).await;
    run_git(
        repo,
        &["symbolic-ref", "refs/heads/feat/s", "refs/heads/main"],
    )
    .await;

    let removal = remove_worktree(repo, path, at("feat/s", &reviewed), false).await;

    assert_eq!(removal.unwrap(), WorktreeRemoval::Removed);
    assert!(!wt.exists(), "the worktree was not removed");
    assert!(
        branch_exists(repo, "main").await,
        "main was deleted through feat/s"
    );
}

fn project(id: &str, path: &str, parent: Option<&str>) -> Project {
    Project {
        id: id.to_string(),
        name: id.to_string(),
        path: path.to_string(),
        kind: Default::default(),
        created_at: String::new(),
        last_opened_at: String::new(),
        parent_project_id: Some(parent.map(str::to_string)),
        available: None,
        git: None,
        pinned_at: None,
        hidden: false,
    }
}

#[tokio::test]
async fn parent_links_point_an_unparented_linked_worktree_at_its_main_checkout() {
    let dir = repo_with_commit().await;
    let linked = dir.path().join("wt");
    add_linked(dir.path().to_str().unwrap(), &linked, "feat/x").await;
    let main = project("main", &canonical(dir.path()), None);

    let orphan = project("linked", &canonical(&linked), None);
    let links = compute_worktree_parent_links(&[main.clone(), orphan]).await;
    assert_eq!(links, vec![("linked".to_string(), "main".to_string())]);

    let parented = project("linked", &canonical(&linked), Some("elsewhere"));
    assert!(
        compute_worktree_parent_links(&[main, parented])
            .await
            .is_empty()
    );
}
