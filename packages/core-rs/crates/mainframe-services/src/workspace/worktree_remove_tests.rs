use super::*;

/// A linked worktree goes with its branch, even when git's metadata for it was
/// already pruned.
#[tokio::test]
async fn removes_linked_worktrees_and_their_branches() {
    let dir = repo_with_commit().await;
    let repo = dir.path().to_str().unwrap();
    let (live, pruned) = (dir.path().join("wt"), dir.path().join("pruned"));
    add_linked(repo, &live, "feat/x").await;
    add_linked(repo, &pruned, "feat/y").await;
    std::fs::remove_dir_all(dir.path().join(".git/worktrees/pruned")).unwrap();

    for (path, branch) in [(&live, "feat/x"), (&pruned, "feat/y")] {
        remove_worktree(repo, path.to_str().unwrap(), Some(branch)).await;
        assert!(!path.exists(), "{branch} directory");
        assert!(!branch_exists(repo, branch).await, "{branch} branch");
    }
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
    let other = tempfile::tempdir().unwrap();
    std::fs::write(other.path().join("notes.txt"), "mine").unwrap();

    for (name, target) in [
        ("main checkout", repo_dir.as_path()),
        ("plain dir", other.path()),
        ("ancestor", parent.path()),
    ] {
        remove_worktree(repo, target.to_str().unwrap(), Some("keep")).await;
        assert!(repo_dir.join(".git").is_dir(), "{name}: main checkout kept");
        assert!(branch_exists(repo, "keep").await, "{name}: branch kept");
    }
    assert!(other.path().join("notes.txt").exists());
    assert!(parent.path().join("notes.txt").exists());
}

fn project(id: &str, path: &str, parent: Option<&str>) -> Project {
    Project {
        id: id.to_string(),
        name: id.to_string(),
        path: path.to_string(),
        created_at: String::new(),
        last_opened_at: String::new(),
        parent_project_id: Some(parent.map(str::to_string)),
        available: None,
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
