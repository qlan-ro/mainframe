//! The repository's own linked worktrees inside a checkout. Their files belong
//! to other sessions, so a capture leaves them out.

use std::path::{Path, PathBuf};

use super::ContinuationResult;
use super::exec::{MoveGit, is_exit_one};
use super::repo::RepoLayout;
use crate::git_parse::parse_worktree_list;

/// Pathspecs that exclude every linked worktree below `layout`'s root. Ignored
/// ones are left out: git skips them, and `git add` fails on a pathspec that
/// names one.
pub(super) async fn excluded(
    git: &MoveGit,
    layout: &RepoLayout,
) -> ContinuationResult<Vec<String>> {
    let admin = tokio::fs::canonicalize(layout.common_dir.join("worktrees")).await;
    let Ok(admin) = admin else {
        return Ok(Vec::new());
    };
    let mut specs = Vec::new();
    // `-z` needs Git 2.36.
    let listed = git.text(&["worktree", "list", "--porcelain"]).await?;
    for entry in parse_worktree_list(&listed) {
        let Ok(path) = tokio::fs::canonicalize(entry.path).await else {
            continue;
        };
        let Some(below) = below(&path, &layout.root) else {
            continue;
        };
        if is_linked(&path, &admin).await && !is_ignored(git, below).await? {
            specs.push(format!(":(exclude,top,literal){below}"));
        }
    }
    Ok(specs)
}

async fn is_ignored(git: &MoveGit, below: &str) -> ContinuationResult<bool> {
    let path = format!("./{below}");
    let check = ["check-ignore", "-q", "--no-index", "--", &path];
    match git.run(&check, None).await {
        Ok(_) => Ok(true),
        Err(error) if is_exit_one(&error) => Ok(false),
        Err(error) => Err(error.into()),
    }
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
