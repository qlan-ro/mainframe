//! New files the member keeps on the source although no rule ignores them.

use std::path::Path;

use super::capture::list;
use super::exec::{MoveGit, is_exit_one, split_nul};
use super::target::exists;
use super::{ContinuationError, ContinuationResult};

/// The files one capture must not carry.
#[derive(Debug, Clone, Copy)]
pub(super) enum LeaveOut<'a> {
    /// Refuses a path that is not a new file.
    Chosen(&'a [String]),
    /// Chosen for an earlier capture. A path Git tracks since then travels.
    Agreed(&'a [String]),
}

impl LeaveOut<'_> {
    pub(super) const NOTHING: Self = Self::Chosen(&[]);
}

#[derive(Debug, Default)]
pub(super) struct LeftOut {
    /// Every path the capture skips, also one with no file now.
    pub(super) skipped: Vec<String>,
    /// Those that have a file, which stays where it is.
    pub(super) files: Vec<String>,
    /// Those of `skipped` that no rule ignores.
    named: Vec<String>,
}

impl LeftOut {
    /// Matches the chosen paths to files by the exact name Git gives them, so
    /// a path in another case is refused instead of travelling unnoticed.
    pub(super) async fn find(
        staged: &MoveGit,
        root: &Path,
        leave_out: LeaveOut<'_>,
    ) -> ContinuationResult<Self> {
        let (LeaveOut::Chosen(paths) | LeaveOut::Agreed(paths)) = leave_out;
        if paths.is_empty() {
            return Ok(Self::default());
        }
        if let Some(path) = paths.iter().find(|path| !is_plain(path)) {
            return Err(ContinuationError::CannotLeaveOut(path.clone()));
        }
        let exact: Vec<String> = paths.iter().map(|p| format!(":(literal){p}")).collect();
        let args = ["ls-files", "-z", "-o", "--"];
        let args: Vec<&str> = args
            .into_iter()
            .chain(exact.iter().map(String::as_str))
            .collect();
        let new = list(staged, &args).await?;
        let mut left = Self::default();
        for path in paths {
            if new.contains(path) {
                left.files.push(path.clone());
            } else if exists(&root.join(path)).await? {
                if matches!(leave_out, LeaveOut::Chosen(_)) {
                    return Err(ContinuationError::CannotLeaveOut(path.clone()));
                }
                continue;
            }
            left.skipped.push(path.clone());
        }
        let ignored = left.ignored(staged).await?;
        let named = left.skipped.iter().filter(|path| !ignored.contains(path));
        left.named = named.cloned().collect();
        Ok(left)
    }

    async fn ignored(&self, git: &MoveGit) -> ContinuationResult<Vec<String>> {
        let ask = ["check-ignore", "--no-index", "-z", "--stdin"];
        match git.run(&ask, Some(nul_ended(&self.skipped))).await {
            Ok(found) => Ok(split_nul(&found)),
            Err(error) if is_exit_one(&error) => Ok(Vec::new()),
            Err(error) => Err(error.into()),
        }
    }

    /// `git add` skips ignored files itself, and fails on a pathspec that names one.
    pub(super) fn pathspecs(&self) -> impl Iterator<Item = String> {
        self.named
            .iter()
            .map(|path| format!(":(exclude,literal){path}"))
    }

    /// Drops the files from `staged`'s index, where an earlier move tracks them.
    pub(super) async fn untrack(&self, staged: &MoveGit) -> ContinuationResult<()> {
        if self.skipped.is_empty() {
            return Ok(());
        }
        let remove = ["update-index", "--force-remove", "-z", "--stdin"];
        staged.run(&remove, Some(nul_ended(&self.skipped))).await?;
        Ok(())
    }
}

fn nul_ended(paths: &[String]) -> Vec<u8> {
    paths
        .iter()
        .flat_map(|path| path.bytes().chain([0]))
        .collect()
}

/// Whether `path` is relative and names one place below the root.
fn is_plain(path: &str) -> bool {
    !path.contains('\0') && path.split('/').all(|part| !matches!(part, "" | "." | ".."))
}

#[cfg(test)]
#[path = "left_out_tests.rs"]
mod tests;
