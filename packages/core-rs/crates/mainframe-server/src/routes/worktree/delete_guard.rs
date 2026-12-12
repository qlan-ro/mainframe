//! A worktree delete refuses to lose work, says what it would lose, and goes
//! ahead only when the caller sends that text back.

use std::sync::Arc;

use axum::http::StatusCode;
use mainframe_services::workspace::{
    RemovalLoss, WorktreeRemoval, get_worktrees, remove_worktree, remove_worktree_keeping_work,
    short_branch, work_lost_by_removal,
};

use crate::ctx::AppCtx;
use crate::input_error::InputError;
use crate::respond::ApiError;

pub(super) struct RegisteredWorktree {
    pub real_path: String,
    pub listed_path: String,
    /// The branch the delete may remove: the one the worktree has checked out.
    pub branch: Option<String>,
}

pub(super) async fn registered_worktree(
    project_path: &str,
    worktree_path: &str,
    branch_name: Option<String>,
) -> Result<RegisteredWorktree, ApiError> {
    let real_project_path = tokio::fs::canonicalize(project_path)
        .await
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|_| project_path.to_string());
    let real_worktree_path = tokio::fs::canonicalize(worktree_path)
        .await
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|_| InputError::Rejected("Worktree path does not exist"))?;
    if real_worktree_path == real_project_path {
        return Err(InputError::Rejected("Cannot delete the main worktree").into());
    }

    let worktrees = get_worktrees(project_path).await;
    let matched = worktrees
        .into_iter()
        .find(|wt| wt.path == real_worktree_path || wt.path == worktree_path);
    let Some(matched) = matched else {
        return Err(InputError::Rejected(
            "Worktree path is not a registered worktree of this project",
        )
        .into());
    };
    let checked_out = matched.branch.as_deref().map(short_branch);
    // A named branch the worktree does not have checked out belongs to someone else: keep it.
    let branch = match branch_name.as_deref() {
        Some(named) if checked_out != Some(named) => None,
        _ => checked_out.map(str::to_string),
    };
    Ok(RegisteredWorktree {
        real_path: real_worktree_path,
        listed_path: matched.path,
        branch,
    })
}

/// What deleting the worktree now would lose, as the 409 text; `None` when nothing.
pub(super) async fn lost_work(
    ctx: &Arc<AppCtx>,
    project_path: &str,
    worktree_path: &str,
    branch: Option<&str>,
) -> Option<String> {
    let mut lost = Vec::new();
    if ctx.chat.chat_manager.worktree_in_use(worktree_path).await {
        lost.push("open sessions still use it".to_string());
    }
    for work in work_lost_by_removal(project_path, worktree_path, branch).await {
        lost.push(describe(&work, branch.unwrap_or_default()));
    }
    let lost = lost.join("; ");
    (!lost.is_empty()).then(|| format!("Deleting this worktree would lose work: {lost}."))
}

/// A delete loses work only when the caller sends back the text it was shown and it still holds.
pub(super) fn forced(lost: Option<String>, acknowledged: Option<&str>) -> Result<bool, ApiError> {
    match lost {
        None => Ok(false),
        Some(lost) if acknowledged == Some(lost.as_str()) => Ok(true),
        Some(lost) => Err(ApiError::new(StatusCode::CONFLICT, lost)),
    }
}

pub(super) async fn remove(
    project_path: &str,
    worktree_path: &str,
    branch: Option<&str>,
    force: bool,
    acknowledged: Option<&str>,
) -> Result<(), ApiError> {
    if !force {
        let kept = remove_worktree_keeping_work(project_path, worktree_path, branch).await;
        if kept == WorktreeRemoval::Removed {
            return Ok(());
        }
        tracing::warn!(path = %worktree_path, ?kept, "unforced worktree delete was refused after its checks passed");
        if acknowledged != Some(GIT_REFUSED) {
            return Err(ApiError::new(StatusCode::CONFLICT, GIT_REFUSED));
        }
    }
    remove_worktree(project_path, worktree_path, branch).await;
    Ok(())
}

const GIT_REFUSED: &str = "Git refused to remove this worktree, or its state changed during the delete. Deleting it anyway skips git's checks.";

fn describe(work: &RemovalLoss, branch: &str) -> String {
    match work {
        RemovalLoss::UncommittedChanges(count) => {
            format!(
                "it has uncommitted changes in {}",
                counted(*count as u64, "file")
            )
        }
        RemovalLoss::HiddenEdits => {
            "it has files marked assume-unchanged or skip-worktree, whose edits git does not show"
                .to_string()
        }
        RemovalLoss::WorktreeCommits(count) => format!(
            "its HEAD or a ref of its own has {} that no branch, tag or remote holds",
            counted(*count, "commit")
        ),
        RemovalLoss::BranchCommits(count) => format!(
            "branch {branch} has {} that no other branch, tag or remote holds",
            counted(*count, "commit")
        ),
        RemovalLoss::NestedWorktree(path) => {
            format!("worktree {path} is inside it and would be deleted with everything in it")
        }
        RemovalLoss::NestedRepository(path) => {
            format!(
                "repository {path} is inside it, in a folder git ignores, and would be deleted with everything in it"
            )
        }
        RemovalLoss::Submodules => {
            "it contains submodule directories, and work inside them is not checked".to_string()
        }
        RemovalLoss::PausedRebase => {
            "a rebase is paused in it, and its original commits may be held nowhere else"
                .to_string()
        }
        RemovalLoss::Locked => "it is locked".to_string(),
        RemovalLoss::Unreadable => "git could not confirm that it is clean".to_string(),
    }
}

fn counted(count: u64, noun: &str) -> String {
    if count == 1 {
        format!("1 {noun}")
    } else {
        format!("{count} {noun}s")
    }
}
