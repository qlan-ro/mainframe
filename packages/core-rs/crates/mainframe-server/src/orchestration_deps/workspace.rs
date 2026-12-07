//! Workspace validation for agent-launched chats. Worktrees live outside the
//! project root, so `resolveAndValidatePath` cannot apply; instead a path
//! must be one `git worktree list` reports for the project, and branch
//! names pass the same rule the worktree routes use.

use mainframe_git::{GitExecError, GitTimeout, exec_git};
use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};

/// A conservative branch-name rule (letters, digits, `. _ / -`, no `..`,
/// alphanumeric first), shared with `routes/worktree.rs`.
pub(crate) fn branch_name_ok(name: &str) -> bool {
    if name.is_empty() || name.contains("..") {
        return false;
    }
    let mut chars = name.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_alphanumeric() {
        return false;
    }
    name.chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '/' | '-'))
}

pub(super) fn invalid(message: impl Into<String>) -> PortError {
    PortError::Public(ToolError::new(ErrorCode::WorkspaceInvalid, message))
}

/// `new_worktree`: both names valid and the base branch present.
pub(super) async fn check_new_worktree(
    project_path: &str,
    base_branch: &str,
    branch_name: &str,
) -> Result<(), PortError> {
    if !branch_name_ok(branch_name) {
        return Err(invalid(format!("Invalid branch name: {branch_name}")));
    }
    if !branch_name_ok(base_branch) {
        return Err(invalid(format!("Invalid base branch: {base_branch}")));
    }
    let commit = format!("{base_branch}^{{commit}}");
    let args = ["rev-parse", "--verify", "--quiet", &commit];
    exec_git(&args, project_path, GitTimeout::Default)
        .await
        .map(|_| ())
        .map_err(|err| match err {
            GitExecError::Failed {
                code: Some(1),
                stderr,
                ..
            } if stderr.is_empty() => invalid(format!("Base branch {base_branch} does not exist")),
            err => PortError::Internal(format!("cannot verify base branch: {err}")),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn branch_names_follow_the_worktree_route_rule() {
        assert!(branch_name_ok("feat/mcp-server"));
        assert!(!branch_name_ok("-x"));
        assert!(!branch_name_ok("a..b"));
        assert!(!branch_name_ok("a b"));
    }
}
