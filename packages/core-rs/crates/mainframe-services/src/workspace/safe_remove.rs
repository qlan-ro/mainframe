//! Removing a chat's worktree and branch without losing work.

use mainframe_git::GitTimeout;
use serde::Serialize;

use super::worktree::{branch_exists, run_worktree_git};

/// What a removal that keeps unsaved work did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum WorktreeRemoval {
    Removed,
    /// The worktree is gone; its branch holds commits no other ref has.
    BranchKept,
    /// Another open chat is bound to the worktree.
    InUse,
    UncommittedChanges,
    /// HEAD holds commits no branch, tag or remote has.
    UnpushedCommits,
    /// Git refused, or the directory could not be checked.
    Refused,
}

/// One thing a removal would destroy, or one reason it cannot be checked. The
/// counts make an acknowledgement of the losses stale once they grow.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RemovalLoss {
    /// How many entries `git status` lists.
    UncommittedChanges(usize),
    /// Files marked `assume-unchanged` or `skip-worktree`, whose edits `git status` hides.
    HiddenEdits,
    /// How many commits only HEAD or a per-worktree ref holds.
    WorktreeCommits(u64),
    /// How many commits only the worktree's branch holds.
    BranchCommits(u64),
    /// Another worktree's directory is inside this one.
    NestedWorktree(String),
    /// A repository, or another repository's worktree, inside an ignored folder.
    NestedRepository(String),
    /// Submodule directories with content, which `git status` does not look into.
    Submodules,
    /// A rebase stopped midway; its original commits may be held nowhere else.
    PausedRebase,
    Locked,
    Unreadable,
}

impl RemovalLoss {
    fn kept_as(&self) -> WorktreeRemoval {
        match self {
            Self::UncommittedChanges(_) => WorktreeRemoval::UncommittedChanges,
            Self::WorktreeCommits(_) => WorktreeRemoval::UnpushedCommits,
            Self::BranchCommits(_) => WorktreeRemoval::BranchKept,
            _ => WorktreeRemoval::Refused,
        }
    }
}

/// Removes the worktree only when it is clean, and its branch only when every
/// commit on it is reachable from another branch, a tag or a remote.
pub async fn remove_worktree_keeping_work(
    project_path: &str,
    worktree_path: &str,
    branch_name: Option<&str>,
) -> WorktreeRemoval {
    // expected: an unreadable path reads as present, so the checks below decide
    if tokio::fs::try_exists(worktree_path).await.unwrap_or(true) {
        if let Some(kept) = unsaved_work(worktree_path).await.first() {
            return kept.kept_as();
        }
        let remove = ["worktree", "remove", "--", worktree_path];
        if let Err(error) = run_worktree_git(&remove, project_path, GitTimeout::Default).await {
            tracing::warn!(%error, path = %worktree_path, "git refused to remove the worktree; leaving it in place");
            return WorktreeRemoval::Refused;
        }
    } else if let Err(error) =
        run_worktree_git(&["worktree", "prune"], project_path, GitTimeout::Default).await
    {
        tracing::warn!(%error, path = %project_path, operation = "worktree_prune", "failed to prune removed worktree references");
    }
    match branch_name {
        Some(branch) if branch_exists(project_path, branch).await => {
            delete_branch_without_own_commits(project_path, branch).await
        }
        _ => WorktreeRemoval::Removed,
    }
}

/// Everything removing the worktree and its branch now would lose. Removes nothing.
pub async fn work_lost_by_removal(
    project_path: &str,
    worktree_path: &str,
    branch_name: Option<&str>,
) -> Vec<RemovalLoss> {
    // expected: an unreadable path reads as present, so the checks below decide
    let mut lost = if tokio::fs::try_exists(worktree_path).await.unwrap_or(true) {
        unsaved_work(worktree_path).await
    } else {
        Vec::new()
    };
    if let Some(branch) = branch_name
        && branch_exists(project_path, branch).await
    {
        match branch_only_commits(project_path, branch).await {
            Some(0) => {}
            Some(count) => lost.push(RemovalLoss::BranchCommits(count)),
            None => lost.push(RemovalLoss::Unreadable),
        }
    }
    lost
}

async fn unsaved_work(worktree_path: &str) -> Vec<RemovalLoss> {
    let mut found = match super::removal_hazards::status_losses(worktree_path).await {
        Some(losses) => losses,
        None => return vec![RemovalLoss::Unreadable],
    };
    // Per-worktree refs are deleted with the worktree, so their commits count as HEAD's do.
    let own = ["HEAD", "--glob=refs/worktree/*", "--glob=refs/bisect/*"];
    let elsewhere = ["--branches", "--tags", "--remotes"];
    match commits_only_on(&own, &elsewhere, worktree_path).await {
        Some(0) => {}
        Some(count) => found.push(RemovalLoss::WorktreeCommits(count)),
        None => found.push(RemovalLoss::Unreadable),
    }
    found.extend(super::removal_hazards::hazards(worktree_path).await);
    super::removal_hazards::name_nested_worktrees_once(&mut found).await;
    let mut unique = Vec::with_capacity(found.len());
    for loss in found {
        if !unique.contains(&loss) {
            unique.push(loss);
        }
    }
    unique
}

/// How many commits on `branch` no other branch, tag or remote holds.
async fn branch_only_commits(project_path: &str, branch: &str) -> Option<u64> {
    let head = format!("refs/heads/{branch}");
    let exclude = format!("--exclude={branch}");
    let elsewhere = ["--tags", "--remotes", &exclude, "--branches"];
    commits_only_on(&[&head], &elsewhere, project_path).await
}

async fn delete_branch_without_own_commits(project_path: &str, branch: &str) -> WorktreeRemoval {
    if branch_only_commits(project_path, branch).await != Some(0) {
        return WorktreeRemoval::BranchKept;
    }
    let delete = ["branch", "-D", "--", branch];
    match run_worktree_git(&delete, project_path, GitTimeout::Default).await {
        Ok(_) => WorktreeRemoval::Removed,
        Err(error) => {
            tracing::warn!(%error, path = %project_path, operation = "branch_delete", "failed to delete worktree branch");
            WorktreeRemoval::BranchKept
        }
    }
}

/// How many commits `revs` reach that none of `elsewhere` does.
async fn commits_only_on(revs: &[&str], elsewhere: &[&str], cwd: &str) -> Option<u64> {
    let mut args = vec!["rev-list", "--count"];
    args.extend_from_slice(revs);
    args.push("--not");
    args.extend_from_slice(elsewhere);
    match run_worktree_git(&args, cwd, GitTimeout::Default).await {
        Ok(count) => count.trim().parse().ok(),
        Err(error) => {
            tracing::warn!(%error, path = %cwd, "could not count commits; keeping them");
            None
        }
    }
}

#[cfg(test)]
#[path = "safe_remove_tests.rs"]
mod tests;
