//! What an import carries over from the session's life in the terminal.

use std::path::Path;

use mainframe_services::workspace::{WorktreeEntry, is_worktree_present, short_branch};

use mainframe_types::paths::SessionFolders;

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

/// Where `project`'s sessions ran: in its folder, and in the same folder of the
/// worktrees made from it that lie elsewhere. A project that is itself a linked
/// worktree has none of its own.
pub(super) fn session_folders(worktrees: &[WorktreeEntry], project: String) -> SessionFolders {
    let real = std::fs::canonicalize(&project).unwrap_or_else(|_| project.clone().into());
    let mut folders = SessionFolders::from(project.as_str());
    let Some((main, linked)) = worktrees.split_first() else {
        return folders;
    };
    let Ok(place) = real.strip_prefix(&main.path) else {
        return folders;
    };
    if linked.iter().any(|tree| real.starts_with(&tree.path)) {
        return folders;
    }
    let elsewhere = linked
        .iter()
        .filter(|tree| !Path::new(&tree.path).starts_with(&real) && is_worktree_present(&tree.path))
        .map(|tree| match place.as_os_str().is_empty() {
            true => tree.path.clone(),
            false => Path::new(&tree.path)
                .join(place)
                .to_string_lossy()
                .into_owned(),
        });
    folders.worktrees = elsewhere.collect();
    folders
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
