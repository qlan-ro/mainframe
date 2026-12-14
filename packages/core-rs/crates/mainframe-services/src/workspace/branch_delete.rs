//! Deleting a worktree's branch only at the commit the removal reviewed.

use std::path::{Path, PathBuf};

use mainframe_git::GitTimeout;

use super::worktree::run_worktree_git;

/// A branch, and the commit it pointed at when its losses were read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BranchAt<'a> {
    pub name: &'a str,
    pub tip: &'a str,
}

/// The commit `branch` points at, or `None` when it does not exist.
pub async fn branch_tip(project_path: &str, branch: &str) -> Option<String> {
    let head = format!("refs/heads/{branch}");
    let verify = ["rev-parse", "--verify", "--quiet", &head];
    run_worktree_git(&verify, project_path, GitTimeout::Default)
        .await
        .ok()
        .map(|tip| tip.trim().to_string())
        .filter(|tip| !tip.is_empty())
}

/// Deletes the branch only while it still points at `tip` and no checkout has,
/// rebases or bisects it. Returns whether it was deleted.
pub(super) async fn delete_branch_at(project_path: &str, branch: BranchAt<'_>) -> bool {
    let head = format!("refs/heads/{}", branch.name);
    if checked_out_anywhere(project_path, branch.name).await != Some(false) {
        tracing::warn!(path = %project_path, branch = branch.name, "branch is checked out elsewhere or unreadable; keeping it");
        return false;
    }
    // Atomic against the reviewed commit; `--no-deref` so a symbolic ref never deletes its target.
    let delete = ["update-ref", "--no-deref", "-d", &head, branch.tip];
    if let Err(error) = run_worktree_git(&delete, project_path, GitTimeout::Default).await {
        tracing::warn!(%error, path = %project_path, operation = "branch_delete", "branch moved or could not be deleted; keeping it");
        return false;
    }
    let section = format!("branch.{}", branch.name);
    let drop_config = ["config", "--remove-section", &section];
    // expected: most branches have no config section, which git reports as an error
    if let Err(error) = run_worktree_git(&drop_config, project_path, GitTimeout::Default).await {
        tracing::debug!(%error, branch = branch.name, "no branch config removed");
    }
    true
}

async fn checked_out_anywhere(project_path: &str, name: &str) -> Option<bool> {
    let head = format!("refs/heads/{name}");
    let list = ["worktree", "list", "--porcelain"];
    let listing = run_worktree_git(&list, project_path, GitTimeout::Default)
        .await
        .ok()?;
    if listing
        .lines()
        .any(|line| line.strip_prefix("branch ") == Some(head.as_str()))
    {
        return Some(true);
    }
    // A rebase or bisect detaches HEAD, so `worktree list` no longer names the branch it holds.
    for dir in git_dirs(project_path).await? {
        let held = [
            ("rebase-merge/head-name", head.as_str()),
            ("rebase-apply/head-name", head.as_str()),
            ("BISECT_START", name),
        ];
        for (file, names) in held {
            match tokio::fs::read_to_string(dir.join(file)).await {
                Ok(text) if text.trim() == names => return Some(true),
                Ok(_) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(_) => return None,
            }
        }
    }
    Some(false)
}

/// The shared git directory and every linked worktree's own.
async fn git_dirs(project_path: &str) -> Option<Vec<PathBuf>> {
    let common = ["rev-parse", "--path-format=absolute", "--git-common-dir"];
    let common = run_worktree_git(&common, project_path, GitTimeout::Default)
        .await
        .ok()?;
    let common = Path::new(common.trim()).to_path_buf();
    let mut dirs = vec![common.clone()];
    match tokio::fs::read_dir(common.join("worktrees")).await {
        Ok(mut entries) => {
            while let Some(entry) = entries.next_entry().await.ok()? {
                dirs.push(entry.path());
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(_) => return None,
    }
    Some(dirs)
}
