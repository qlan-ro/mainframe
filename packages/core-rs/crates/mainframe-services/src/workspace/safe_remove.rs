//! Removing a chat's worktree and branch without losing work.

use mainframe_git::GitTimeout;
use serde::Serialize;

use super::branch_delete::{BranchAt, branch_tip, delete_branch_at};
use super::changed_copies::changed_copies;
use super::default_branch::{LooseCommit, branch_work, default_branch};
use super::linked_files::LinkedFiles;
use super::removal_hazards::OWN_REFS;
use super::removal_target::head_ref;
use super::worktree::{branch_exists, run_worktree_git, run_worktree_remove, short_branch};

/// What a removal that keeps unsaved work did.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum WorktreeRemoval {
    Removed,
    /// The worktree is gone; its branch holds commits no other ref has, or it
    /// had another branch checked out than the one named.
    BranchKept,
    /// Another open chat is bound to the worktree.
    InUse,
    UncommittedChanges,
    /// HEAD holds commits no branch, tag or remote has.
    UnpushedCommits,
    /// A file the chat links to is in no commit and could not be copied.
    LinkedFiles,
    /// Ignored files that are nowhere else, and that the person wasn't told of.
    IgnoredFiles,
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
    /// The commits only the worktree's branch holds, whose work the default branch lacks too.
    BranchCommits(Vec<LooseCommit>),
    /// Another worktree's directory is inside this one.
    NestedWorktree(String),
    /// A repository, or another repository's worktree, inside an untracked or ignored folder.
    NestedRepository(String),
    /// Submodule directories with content, which `git status` does not look into.
    Submodules,
    /// A rebase stopped midway; its original commits may be held nowhere else.
    PausedRebase,
    Locked,
    Unreadable,
}

impl RemovalLoss {
    /// Whether a forced removal can be bound to exactly this loss. Nested
    /// repositories, submodules, paused rebases and unreadable state hold work
    /// the acknowledgement cannot name, so nothing may force past them.
    pub fn can_be_acknowledged(&self) -> bool {
        !matches!(
            self,
            Self::NestedWorktree(_)
                | Self::NestedRepository(_)
                | Self::Submodules
                | Self::PausedRebase
                | Self::Unreadable
        )
    }

    fn kept_as(&self) -> WorktreeRemoval {
        match self {
            Self::UncommittedChanges(_) => WorktreeRemoval::UncommittedChanges,
            Self::WorktreeCommits(_) => WorktreeRemoval::UnpushedCommits,
            Self::BranchCommits(_) => WorktreeRemoval::BranchKept,
            _ => WorktreeRemoval::Refused,
        }
    }
}

/// When a removal takes the worktree's branch along.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BranchRule {
    /// Its work is in the default branch, or another local branch or a tag has it.
    Saved,
    /// Nothing is lost at this moment: a remote's copy counts too.
    Copied,
    Keep,
}

/// The ignored files a removal may take along although they are nowhere else.
#[derive(Debug, Clone, Default)]
pub struct AgreedLoss {
    /// What the worktree's sessions link to. Its `kept` files have copies by now.
    pub linked: LinkedFiles,
    /// What the person was told goes, as [`changed_copies`] names it.
    pub named: Vec<String>,
}

/// Removes the worktree only when it is clean and has no more ignored files than `agreed`, and its
/// branch only as `rule` allows. A worktree switched away from `branch_name` loses no branch.
pub async fn remove_worktree_keeping_work(
    project_path: &str,
    worktree_path: &str,
    branch_name: Option<&str>,
    rule: BranchRule,
    agreed: &AgreedLoss,
) -> WorktreeRemoval {
    let head = head_ref(worktree_path).await;
    let checked_out = head.as_deref().map(short_branch);
    let switched = checked_out.is_some() && checked_out != branch_name;
    // expected: an unreadable path reads as present, so the checks below decide
    if tokio::fs::try_exists(worktree_path).await.unwrap_or(true) {
        if let Some(kept) = unsaved_work(worktree_path).await.first() {
            return kept.kept_as();
        }
        match changed_copies(project_path, worktree_path, &agreed.linked).await {
            Some(lost) if lost.iter().all(|file| agreed.named.contains(file)) => {}
            Some(_) => return WorktreeRemoval::IgnoredFiles,
            None => return WorktreeRemoval::Refused,
        }
        let remove = ["worktree", "remove", "--", worktree_path];
        if let Err(error) = run_worktree_remove(&remove, project_path).await {
            tracing::warn!(%error, path = %worktree_path, "git refused to remove the worktree; leaving it in place");
            return WorktreeRemoval::Refused;
        }
    } else if let Err(error) =
        run_worktree_git(&["worktree", "prune"], project_path, GitTimeout::Default).await
    {
        tracing::warn!(%error, path = %project_path, operation = "worktree_prune", "failed to prune removed worktree references");
    }
    match branch_name {
        Some(_) if switched || rule == BranchRule::Keep => WorktreeRemoval::BranchKept,
        Some(branch) if branch_exists(project_path, branch).await => {
            delete_saved_branch(project_path, branch, rule).await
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
        let work = match branch_tip(project_path, branch).await {
            Some(tip) => branch_work(project_path, branch, &tip).await,
            None => None,
        };
        match work {
            Some(work) if work.nowhere.is_empty() => {}
            Some(work) => lost.push(RemovalLoss::BranchCommits(work.nowhere)),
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
    let elsewhere = ["--branches", "--tags", "--remotes"];
    match commits_only_on(&OWN_REFS, &elsewhere, worktree_path).await {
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

/// Deletes the branch at the commit its check read, so a commit added after the check keeps it.
async fn delete_saved_branch(
    project_path: &str,
    branch: &str,
    rule: BranchRule,
) -> WorktreeRemoval {
    let Some(tip) = branch_tip(project_path, branch).await else {
        return WorktreeRemoval::BranchKept;
    };
    let goes = match branch_work(project_path, branch, &tip).await {
        Some(work) if rule == BranchRule::Saved => {
            // The default branch itself never goes along with a session.
            let default = default_branch(project_path).await;
            work.is_saved() && default.is_none_or(|default| default.name != branch)
        }
        Some(work) => work.nowhere.is_empty(),
        None => false,
    };
    if !goes {
        return WorktreeRemoval::BranchKept;
    }
    let target = BranchAt {
        name: branch,
        tip: &tip,
    };
    if delete_branch_at(project_path, target).await {
        WorktreeRemoval::Removed
    } else {
        WorktreeRemoval::BranchKept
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
