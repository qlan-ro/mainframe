//! Which linked worktree a delete names: exactly one registration of this
//! project, whose git directory is the one the path really uses.

use axum::http::StatusCode;
use mainframe_services::workspace::{get_worktrees, linked_worktree, short_branch};

use crate::input_error::InputError;
use crate::respond::ApiError;

const UNREGISTERED: &str = "Worktree path is not a registered worktree of this project";
pub(super) const OTHER_BRANCH: &str =
    "The worktree at this path does not have that branch checked out";

#[derive(Debug, PartialEq, Eq)]
pub(super) struct RegisteredWorktree {
    pub real_path: String,
    pub listed_path: String,
    /// The branch the delete may remove: the one the worktree has checked out.
    pub branch: Option<String>,
}

/// The worktree the request names, once it is shown to be this project's linked worktree.
pub(super) async fn registered_worktree(
    project_path: &str,
    worktree_path: &str,
    branch_name: Option<&str>,
) -> Result<RegisteredWorktree, ApiError> {
    let real_worktree_path = canonical(worktree_path)
        .await
        .ok_or(InputError::Rejected("Worktree path does not exist"))?;
    if Some(&real_worktree_path) == canonical(project_path).await.as_ref() {
        return Err(InputError::Rejected("Cannot delete the main worktree").into());
    }
    let mut matched = Vec::new();
    for wt in get_worktrees(project_path).await {
        // A registered path now resolving elsewhere names a different directory.
        if canonical(&wt.path).await.as_ref() == Some(&real_worktree_path) {
            matched.push(wt);
        }
    }
    let matched = match <[_; 1]>::try_from(matched) {
        Ok([only]) => only,
        Err(none) if none.is_empty() => return Err(InputError::Rejected(UNREGISTERED).into()),
        Err(_) => {
            let ambiguous = "More than one registered worktree resolves to this path";
            return Err(InputError::Rejected(ambiguous).into());
        }
    };
    let linked = linked_worktree(project_path, &real_worktree_path)
        .await
        .ok_or(InputError::Rejected(UNREGISTERED))?;
    if linked.registered_at != matched.path || linked.head != matched.branch {
        return Err(InputError::Rejected(UNREGISTERED).into());
    }
    let checked_out = matched.branch.as_deref().map(short_branch);
    if let Some(named) = branch_name
        && checked_out != Some(named)
    {
        return Err(ApiError::new(StatusCode::CONFLICT, OTHER_BRANCH));
    }
    Ok(RegisteredWorktree {
        real_path: real_worktree_path,
        listed_path: matched.path,
        branch: checked_out.map(str::to_string),
    })
}

async fn canonical(path: &str) -> Option<String> {
    let real = tokio::fs::canonicalize(path).await.ok()?;
    Some(real.to_string_lossy().into_owned())
}
