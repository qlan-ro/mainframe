//! What an import carries over from the session's life in the terminal.

use std::path::Path;

use mainframe_services::workspace::{WorktreeEntry, is_worktree_present, short_branch};

use super::ImportTitle;

/// The session to bring in, as `scan_page` listed it.
#[derive(Debug, Clone, Copy, Default)]
pub struct ImportRequest<'a> {
    pub session_id: &'a str,
    pub adapter_id: &'a str,
    pub title: Option<ImportTitle<'a>>,
    pub created_at: Option<&'a str>,
    pub modified_at: Option<&'a str>,
    /// Where it ran, and the model that answered last.
    pub cwd: Option<&'a str>,
    pub model: Option<&'a str>,
}

/// The project's linked worktree around `cwd` and the branch checked out there now.
pub(super) fn worktree_around(
    worktrees: &[WorktreeEntry],
    project: &str,
    cwd: &str,
) -> Option<(String, Option<String>)> {
    let around = worktrees
        .iter()
        .enumerate()
        .filter(|(_, tree)| Path::new(cwd).starts_with(&tree.path))
        .max_by_key(|(_, tree)| tree.path.len());
    let (index, tree) = around?;
    if index == 0 || tree.path == project || !is_worktree_present(&tree.path) {
        return None;
    }
    let branch = tree.branch.as_deref().map(short_branch).map(str::to_owned);
    Some((tree.path.clone(), branch))
}
