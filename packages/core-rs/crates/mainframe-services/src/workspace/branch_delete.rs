//! Deleting a worktree's branch only at the commit the removal reviewed.

use mainframe_git::GitTimeout;

use super::worktree::run_worktree_git;

/// A branch, and the commit it pointed at when its losses were read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BranchAt<'a> {
    pub name: &'a str,
    pub tip: &'a str,
}

/// The commit `branch` points at, or `None` when it does not exist.
pub async fn branch_tip(project_path: &str, branch: &str) -> Option<String> {
    let head = format!("refs/heads/{branch}");
    let verify = ["rev-parse", "--verify", "--quiet", &head];
    run_worktree_git(&verify, project_path, GitTimeout::Default)
        .await
        .ok()
        .map(|tip| tip.trim().to_string())
        .filter(|tip| !tip.is_empty())
}

/// Deletes the branch only while it still points at `tip` and no checkout has
/// it. Returns whether it was deleted.
pub(super) async fn delete_branch_at(project_path: &str, branch: BranchAt<'_>) -> bool {
    let head = format!("refs/heads/{}", branch.name);
    if checked_out_anywhere(project_path, &head).await != Some(false) {
        tracing::warn!(path = %project_path, branch = branch.name, "branch is checked out elsewhere or unreadable; keeping it");
        return false;
    }
    // Atomic against the reviewed commit: a branch that moved since is kept.
    let delete = ["update-ref", "-d", &head, branch.tip];
    if let Err(error) = run_worktree_git(&delete, project_path, GitTimeout::Default).await {
        tracing::warn!(%error, path = %project_path, operation = "branch_delete", "branch moved or could not be deleted; keeping it");
        return false;
    }
    let section = format!("branch.{}", branch.name);
    let drop_config = ["config", "--remove-section", &section];
    // expected: most branches have no config section, which git reports as an error
    if let Err(error) = run_worktree_git(&drop_config, project_path, GitTimeout::Default).await {
        tracing::debug!(%error, branch = branch.name, "no branch config removed");
    }
    true
}

async fn checked_out_anywhere(project_path: &str, head: &str) -> Option<bool> {
    let list = ["worktree", "list", "--porcelain"];
    let listing = run_worktree_git(&list, project_path, GitTimeout::Default)
        .await
        .ok()?;
    Some(
        listing
            .lines()
            .any(|line| line.strip_prefix("branch ") == Some(head)),
    )
}
