use mainframe_git::{GitTimeout, exec_git, git_parse::parse_worktree_list};
use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_services::workspace::short_branch;

/// `existing_worktree`: the canonical path must be one of the project's
/// worktrees. Returns the canonical path and its branch, if any.
pub(crate) async fn check_existing_worktree(
    project_path: &str,
    requested: &str,
) -> Result<(String, Option<String>), PortError> {
    let not_a_worktree = || {
        PortError::Public(ToolError::new(
            ErrorCode::WorkspaceInvalid,
            "The path is not a linked worktree of this project",
        ))
    };
    let wanted = tokio::fs::canonicalize(requested)
        .await
        .map_err(|_| not_a_worktree())?;
    let output = exec_git(
        &["worktree", "list", "--porcelain"],
        project_path,
        GitTimeout::Default,
    )
    .await
    .map_err(|err| PortError::Internal(format!("cannot list project worktrees: {err}")))?;
    for entry in parse_worktree_list(&output).into_iter().skip(1) {
        let Ok(listed) = tokio::fs::canonicalize(&entry.path).await else {
            continue;
        };
        if listed == wanted {
            let branch = entry.branch.as_deref().map(|b| short_branch(b).to_string());
            return Ok((wanted.to_string_lossy().into_owned(), branch));
        }
    }
    Err(not_a_worktree())
}
