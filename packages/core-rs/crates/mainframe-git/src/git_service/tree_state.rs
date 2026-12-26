//! The working tree's status with a fingerprint of what a commit made from it
//! would take.

use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};

use mainframe_types::git::ActiveOperation;
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::operation::operation_in;
use super::{GitExec, GitService, GitServiceError};
use crate::git_parse::{DiffEntry, parse_status_lines};

/// A changed file, with an opaque `version` that differs whenever the file's
/// content may have changed.
#[derive(Debug, Clone, Serialize)]
pub struct ListedFile {
    #[serde(flatten)]
    pub entry: DiffEntry,
    pub version: String,
}

/// One reading of the working tree.
#[derive(Debug, Clone)]
pub struct WorkingTree {
    pub files: Vec<ListedFile>,
    pub active_operation: Option<ActiveOperation>,
    /// Opaque; equal for two readings only when HEAD, the operation in
    /// progress, the status and every listed file are unchanged.
    pub tree_state: String,
    /// Raw `git status --porcelain -z` output that `files` was parsed from.
    pub(super) status: String,
    pub(super) root: String,
    pub(super) git_dir: PathBuf,
}

impl<E: GitExec> GitService<E> {
    /// Reads HEAD before the status and the files after it, so a change made
    /// during the reading differs from the next one instead of matching it.
    pub async fn working_tree(&self) -> Result<WorkingTree, GitServiceError> {
        // `--revs-only` omits the two HEAD lines on an unborn branch instead of failing.
        let head = self
            .git(argv![
                "rev-parse",
                "--absolute-git-dir",
                "--show-toplevel",
                "--revs-only",
                "HEAD",
                "--symbolic-full-name",
                "HEAD"
            ])
            .await?;
        let mut lines = head.lines();
        let (Some(git_dir), Some(root)) = (lines.next(), lines.next()) else {
            return Err(GitServiceError::UnexpectedOutput(head));
        };
        let unborn_branch = match lines.next() {
            Some(_) => None,
            None => self.head_branch().await?,
        };
        let active_operation = operation_in(Path::new(git_dir)).await;
        let status = self.status_raw().await?;

        let mut hash = Sha256::new();
        hash.update(format!("{head}\0{unborn_branch:?}\0{active_operation:?}\0"));
        hash.update(format!("{}\0{status}", status.len()));
        let mut files = Vec::new();
        for entry in parse_status_lines(&status) {
            let version = self.version(&Path::new(root).join(&entry.path)).await;
            hash.update(format!("\0{version}"));
            files.push(ListedFile { entry, version });
        }
        Ok(WorkingTree {
            files,
            active_operation,
            tree_state: hex::encode(hash.finalize()),
            root: root.to_string(),
            git_dir: PathBuf::from(git_dir),
            status,
        })
    }

    /// Whether every listed file still has the version `tree` was read with.
    pub(super) async fn files_unchanged(&self, tree: &WorkingTree) -> bool {
        for file in &tree.files {
            let path = Path::new(&tree.root).join(&file.entry.path);
            if self.version(&path).await != file.version {
                return false;
            }
        }
        true
    }

    /// What tells one version of a listed path from another: the checked-out
    /// commit for a submodule, otherwise size, times and exec bit. The change
    /// time catches a write that put the modification time back.
    async fn version(&self, path: &Path) -> String {
        // expected: a deleted file is listed too, and any file can vanish here
        let Ok(meta) = tokio::fs::symlink_metadata(path).await else {
            return "absent".to_string();
        };
        if meta.is_dir() {
            let commit = self.checkout_head(path).await.and_then(Result::ok);
            return commit.unwrap_or_default();
        }
        format!(
            "{} {}.{} {}.{} {}",
            meta.len(),
            meta.mtime(),
            meta.mtime_nsec(),
            meta.ctime(),
            meta.ctime_nsec(),
            meta.permissions().mode() & 0o111 != 0
        )
    }
}

#[cfg(test)]
#[path = "tree_state_tests.rs"]
mod tests;
