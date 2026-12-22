//! Committing the whole working tree.

use std::path::Path;

use super::{GitExec, GitService, GitServiceError};
use crate::git_exec::GitExecError;
use crate::git_parse::parse_worktree_list;
use crate::project_lock::acquire_project_lock;

impl<E: GitExec> GitService<E> {
    /// Stages every change (tracked edits, new files, and deletions) and
    /// commits. Fails with [`GitServiceError::NothingToCommit`] on a clean
    /// tree, where `git commit` itself would fail with an empty stderr, and
    /// with [`GitServiceError::UnresolvedConflicts`] while files are unmerged,
    /// because staging them would mark their conflict markers as resolved.
    pub async fn commit_all(&self, message: &str) -> Result<String, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        let unmerged = self.unmerged_paths().await?;
        if !unmerged.is_empty() {
            return Err(GitServiceError::UnresolvedConflicts(unmerged));
        }
        self.stage_all().await?;
        if self.git(argv!["status", "--porcelain"]).await?.is_empty() {
            return Err(GitServiceError::NothingToCommit);
        }
        self.commit_locked(message).await
    }

    /// `git add -A` without the linked worktrees inside this checkout, which
    /// git would stage as gitlinks.
    async fn stage_all(&self) -> Result<(), GitExecError> {
        let mut args = argv!["add", "-A"];
        let worktrees = self.nested_worktrees().await?;
        if !worktrees.is_empty() {
            args.extend(argv!["--", ":(top)"]);
            args.extend(
                worktrees
                    .iter()
                    .map(|path| format!(":(top,exclude,literal){path}")),
            );
        }
        self.git(args).await?;
        Ok(())
    }

    /// Linked worktrees inside this checkout that `git add -A` would stage,
    /// relative to its root. Ignored ones are left out: git skips them, and
    /// fails on a pathspec that names one.
    async fn nested_worktrees(&self) -> Result<Vec<String>, GitExecError> {
        let list = self.git(argv!["worktree", "list", "--porcelain"]).await?;
        let root = self.git(argv!["rev-parse", "--show-toplevel"]).await?;
        let root = Path::new(root.trim_end_matches(['\r', '\n']));
        let mut nested = Vec::new();
        for entry in parse_worktree_list(&list) {
            let path = Path::new(&entry.path);
            let Ok(relative) = path.strip_prefix(root) else {
                continue;
            };
            // A registration can outlive its directory; whatever replaced the
            // directory is ordinary content.
            let present = tokio::fs::try_exists(path.join(".git"))
                .await
                .unwrap_or(true);
            if !relative.as_os_str().is_empty() && present && !self.is_ignored(&entry.path).await {
                nested.push(relative.to_string_lossy().into_owned());
            }
        }
        Ok(nested)
    }

    async fn is_ignored(&self, path: &str) -> bool {
        // expected: git exits 1 for a path it does not ignore
        self.git(argv!["check-ignore", "-q", "--no-index", "--", path])
            .await
            .is_ok()
    }
}

#[cfg(test)]
#[path = "commit_all_tests.rs"]
mod tests;
