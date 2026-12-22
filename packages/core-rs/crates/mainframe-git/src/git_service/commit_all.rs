//! Committing the whole working tree.

use std::path::Path;

use mainframe_types::git::ActiveOperation;

use super::{GitExec, GitService, GitServiceError};
use crate::git_exec::GitExecError;
use crate::git_parse::parse_worktree_list;
use crate::project_lock::acquire_project_lock;

impl<E: GitExec> GitService<E> {
    /// Stages every change (tracked edits, new files, and deletions) and
    /// commits. Fails with [`GitServiceError::NothingToCommit`] or
    /// [`GitServiceError::OnlySubmoduleChanges`] when that stages nothing,
    /// where `git commit` itself would fail with an empty stderr, and
    /// with [`GitServiceError::UnresolvedConflicts`] while files are unmerged,
    /// because staging them would mark their conflict markers as resolved.
    pub async fn commit_all(&self, message: &str) -> Result<String, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        let unmerged = self.unmerged_paths().await?;
        if !unmerged.is_empty() {
            return Err(GitServiceError::UnresolvedConflicts(unmerged));
        }
        self.stage_all().await?;
        // A merge resolved entirely to our side stages nothing but still has
        // to be concluded.
        if !self.has_staged_changes().await?
            && self.active_operation().await != Some(ActiveOperation::Merge)
        {
            let dirty = self.dirty_submodules().await?;
            return Err(if dirty.is_empty() {
                GitServiceError::NothingToCommit
            } else {
                GitServiceError::OnlySubmoduleChanges(dirty)
            });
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

    async fn has_staged_changes(&self) -> Result<bool, GitExecError> {
        // `git commit` counts a moved submodule pointer whatever
        // `submodule.<name>.ignore` says; the flag makes `git diff` agree.
        let args = argv!["diff", "--cached", "--quiet", "--ignore-submodules=dirty"];
        match self.git(args).await {
            Ok(_) => Ok(false),
            Err(GitExecError::Failed { code: Some(1), .. }) => Ok(true),
            Err(err) => Err(err),
        }
    }

    /// Submodules with changes that only a commit inside them can record.
    async fn dirty_submodules(&self) -> Result<Vec<String>, GitExecError> {
        let status = self
            .git(argv!["status", "--porcelain=v2", "-z", "-unormal"])
            .await?;
        Ok(status
            .split('\0')
            .filter_map(dirty_submodule_path)
            .map(String::from)
            .collect())
    }

    async fn is_ignored(&self, path: &str) -> bool {
        // expected: git exits 1 for a path it does not ignore
        self.git(argv!["check-ignore", "-q", "--no-index", "--", path])
            .await
            .is_ok()
    }
}

/// Reads `1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>`, where `<sub>` is
/// `S<c><m><u>` for a submodule: a moved commit, modified and untracked files.
fn dirty_submodule_path(entry: &str) -> Option<&str> {
    let mut fields = entry.strip_prefix("1 ")?.splitn(8, ' ');
    let submodule = fields.nth(1)?.strip_prefix('S')?;
    let path = fields.nth(5)?;
    submodule.contains(['M', 'U']).then_some(path)
}

#[cfg(test)]
#[path = "commit_all_tests.rs"]
mod tests;
