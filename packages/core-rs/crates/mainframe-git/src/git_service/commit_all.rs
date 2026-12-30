//! Committing the changes a person reviewed.

use std::collections::HashSet;

use mainframe_types::git::ActiveOperation;

use super::{GitExec, GitService, GitServiceError, WorkingTree};
use crate::git_exec::GitExecError;
use crate::git_parse::listed_entries;
use crate::project_lock::acquire_project_lock;

impl<E: GitExec> GitService<E> {
    /// Stages every change the status list shows (tracked edits, new files, and
    /// deletions) and commits. `tree_state` is the one read with the list the
    /// person saw; see [`Self::stage_listed`] for the refusals. Fails with
    /// [`GitServiceError::NothingToCommit`] or
    /// [`GitServiceError::OnlySubmoduleChanges`] when that stages nothing,
    /// where `git commit` itself would fail with an empty stderr.
    pub async fn commit_all(
        &self,
        message: &str,
        tree_state: &str,
    ) -> Result<String, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        let tree = self.working_tree().await?;
        if tree.active_operation == Some(ActiveOperation::Rebase) {
            return Err(GitServiceError::RebaseInProgress);
        }
        let staged = self.stage_listed(&tree, tree_state).await?;
        // A merge resolved entirely to our side stages nothing but still has
        // to be concluded.
        if !staged && tree.active_operation != Some(ActiveOperation::Merge) {
            let dirty = self.dirty_submodules().await?;
            return Err(if dirty.is_empty() {
                GitServiceError::NothingToCommit
            } else {
                GitServiceError::OnlySubmoduleChanges(dirty)
            });
        }
        self.commit_locked(message).await
    }

    /// Stages exactly the entries the status list shows, and returns whether
    /// anything is staged. Refuses with [`GitServiceError::TreeChanged`] when
    /// `tree` is no longer what `expected_state` was read from, and with
    /// [`GitServiceError::UnresolvedConflicts`] while files are unmerged,
    /// because staging them would mark their conflict markers as resolved.
    /// Also refuses with `TreeChanged` when a listed file changed or something
    /// else got staged meanwhile; the listed files then stay staged.
    pub(super) async fn stage_listed(
        &self,
        tree: &WorkingTree,
        expected_state: &str,
    ) -> Result<bool, GitServiceError> {
        if tree.tree_state != expected_state {
            return Err(GitServiceError::TreeChanged);
        }
        let unmerged = self.unmerged_paths().await?;
        if !unmerged.is_empty() {
            return Err(GitServiceError::UnresolvedConflicts(unmerged));
        }
        let (removed, updated) = index_changes(&tree.status);
        self.update_index(tree, &["--force-remove"], removed)
            .await?;
        self.update_index(tree, &["--add", "--replace"], updated)
            .await?;
        if !self.files_unchanged(tree).await {
            return Err(GitServiceError::TreeChanged);
        }
        self.staged_as_listed(tree).await
    }

    /// Exact paths, because `git add` refuses a tracked file in an ignored
    /// folder and follows a folder down into a nested repository.
    async fn update_index(
        &self,
        tree: &WorkingTree,
        mode: &[&str],
        paths: String,
    ) -> Result<(), GitExecError> {
        if paths.is_empty() {
            return Ok(());
        }
        let mut args = argv!["-C", tree.root, "update-index"];
        args.extend(mode.iter().map(ToString::to_string));
        args.extend(argv!["-z", "--stdin"]);
        self.git_with_input(args, paths.into_bytes()).await?;
        Ok(())
    }

    /// Whether anything is staged. A staged path that was not listed was put
    /// there by someone else since, so it is [`GitServiceError::TreeChanged`].
    async fn staged_as_listed(&self, tree: &WorkingTree) -> Result<bool, GitServiceError> {
        // `git commit` counts a moved submodule pointer whatever
        // `submodule.<name>.ignore` says; the flag makes `git diff` agree.
        let staged = self
            .git(argv![
                "-C",
                tree.root,
                "diff",
                "--cached",
                "--no-renames",
                "--name-only",
                "-z",
                "--ignore-submodules=dirty"
            ])
            .await?;
        let listed: HashSet<&str> = listed_entries(&tree.status)
            .flat_map(|entry| std::iter::once(entry.path).chain(entry.old_path))
            .collect();
        if staged
            .split_terminator('\0')
            .any(|path| !listed.contains(path))
        {
            return Err(GitServiceError::TreeChanged);
        }
        Ok(!staged.is_empty())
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
}

/// NUL-terminated paths to remove from the index and to update in it, for the
/// listed entries whose latest content is not staged yet.
fn index_changes(status: &str) -> (String, String) {
    let (mut removed, mut updated) = (String::new(), String::new());
    for entry in listed_entries(status) {
        match entry.working {
            ' ' => {}
            'D' => removed.extend([entry.path, "\0"]),
            _ => updated.extend([entry.path, "\0"]),
        }
        if let ('R', Some(old_path)) = (entry.working, entry.old_path) {
            removed.extend([old_path, "\0"]);
        }
    }
    (removed, updated)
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
