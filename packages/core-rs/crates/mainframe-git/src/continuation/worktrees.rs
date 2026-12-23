//! The repository's own linked worktrees inside a checkout. Their files belong
//! to other sessions, so a capture leaves them out.

use std::path::{Path, PathBuf};

use super::ContinuationResult;
use super::capture::list;
use super::exec::MoveGit;
use super::repo::RepoLayout;

/// Pathspecs that exclude every linked worktree below `layout`'s root.
pub(super) async fn excluded(
    git: &MoveGit,
    layout: &RepoLayout,
) -> ContinuationResult<Vec<String>> {
    let admin = tokio::fs::canonicalize(layout.common_dir.join("worktrees")).await;
    let Ok(admin) = admin else {
        return Ok(Vec::new());
    };
    let mut specs = Vec::new();
    for line in list(git, &["worktree", "list", "--porcelain", "-z"]).await? {
        let Some(path) = line.strip_prefix("worktree ") else {
            continue;
        };
        let Ok(path) = tokio::fs::canonicalize(path).await else {
            continue;
        };
        let Some(below) = below(&path, &layout.root) else {
            continue;
        };
        if is_linked(&path, &admin).await {
            specs.push(format!(":(exclude,top,literal){below}"));
        }
    }
    Ok(specs)
}

fn below<'a>(path: &'a Path, root: &Path) -> Option<&'a str> {
    let relative = path.strip_prefix(root).ok()?.to_str()?;
    (!relative.is_empty()).then_some(relative)
}

/// Whether the folder at `path` still is one of this repository's worktrees.
/// Git keeps listing a path after something else took it.
async fn is_linked(path: &Path, admin: &Path) -> bool {
    let Ok(link) = tokio::fs::read_to_string(path.join(".git")).await else {
        return false;
    };
    let Some(target) = link.strip_prefix("gitdir:") else {
        return false;
    };
    let target: PathBuf = path.join(target.trim());
    match tokio::fs::canonicalize(target).await {
        Ok(found) => found.parent() == Some(admin),
        Err(_) => false,
    }
}
