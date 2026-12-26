//! Merge and rebase: running them, classifying conflicts, and continuing or
//! aborting one in progress.

use std::path::Path;

use mainframe_types::git::{ActiveOperation, MergeResult, MergeSummary, RebaseResult};

use super::{AbortResult, END_OF_OPTIONS, GitExec, GitService, GitServiceError};
use crate::git_exec::GitExecError;
use crate::git_parse::{count_auto_merges, parse_diff_stat_summary};
use crate::project_lock::acquire_project_lock;

impl<E: GitExec> GitService<E> {
    /// The merge or rebase in progress, if any.
    pub async fn active_operation(&self) -> Option<ActiveOperation> {
        match self.git_dir().await {
            Ok(git_dir) => operation_in(&git_dir).await,
            Err(err) => {
                tracing::debug!(error = %err, "git dir lookup failed");
                None
            }
        }
    }

    /// Paths left unmerged by a failed merge, pull, or rebase; empty when the
    /// failure was not a conflict.
    pub(super) async fn unmerged_paths(&self) -> Result<Vec<String>, GitExecError> {
        Ok(self
            .git(argv!["diff", "--name-only", "-z", "--diff-filter=U"])
            .await?
            .split('\0')
            .filter(|path| !path.is_empty())
            .map(String::from)
            .collect())
    }

    /// Classifies a failed merge, pull, or rebase: the unmerged paths and git's message
    /// when it stopped on a conflict, or the original error otherwise
    /// (including when the conflict check itself fails).
    pub(super) async fn conflicts_after(
        &self,
        err: GitExecError,
    ) -> Result<(Vec<String>, String), GitExecError> {
        match self.unmerged_paths().await {
            Ok(conflicts) if !conflicts.is_empty() => Ok((conflicts, err.to_string())),
            Ok(_) => Err(err),
            Err(lookup) => {
                tracing::debug!(error = %lookup, "unmerged path lookup failed");
                Err(err)
            }
        }
    }

    pub async fn merge(&self, branch: &str) -> Result<MergeResult, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        match self
            .git_unbounded(argv!["merge", END_OF_OPTIONS, branch])
            .await
        {
            Ok(output) => {
                let summary = parse_diff_stat_summary(&output);
                Ok(MergeResult::Success {
                    summary: MergeSummary {
                        // Wire contract: clients read the auto-merged file count as `commits`.
                        commits: i64::try_from(count_auto_merges(&output)).unwrap_or(i64::MAX),
                        insertions: summary.insertions,
                        deletions: summary.deletions,
                    },
                })
            }
            Err(err) => match self.conflicts_after(err).await {
                Ok((conflicts, message)) => Ok(MergeResult::Conflict { conflicts, message }),
                Err(err) => Err(err.into()),
            },
        }
    }

    pub async fn rebase(&self, branch: &str) -> Result<RebaseResult, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        self.run_rebase(argv!["rebase", END_OF_OPTIONS, branch])
            .await
    }

    /// Stages the listed changes and continues the stopped rebase, keeping
    /// every commit's message and author. `tree_state` is the one read with
    /// the list the person saw.
    pub async fn continue_rebase(&self, tree_state: &str) -> Result<RebaseResult, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        let tree = self.working_tree().await?;
        if tree.active_operation != Some(ActiveOperation::Rebase) {
            return Err(GitServiceError::NoRebaseInProgress);
        }
        let staged = self.stage_listed(&tree, tree_state).await?;
        // A merge resolved entirely to our side stages nothing, and `--continue` would drop it.
        let merging = exists(&tree.git_dir.join("MERGE_HEAD")).await;
        if (staged || merging) && stopped_before_commit(&tree.git_dir).await {
            // `--continue` drops message lines that start with `#`. Like it, this skips the hooks.
            self.git(argv!["commit", "--no-verify", "-C", "REBASE_HEAD"])
                .await?;
        }
        self.run_rebase(argv!["rebase", "--continue"]).await
    }

    /// Runs a rebase command and tells a finished rebase from one that stopped
    /// on a conflict. A stop for any other reason is an error.
    async fn run_rebase(&self, args: Vec<String>) -> Result<RebaseResult, GitServiceError> {
        let outcome = self.git_unbounded(args).await;
        let stopped = self.active_operation().await == Some(ActiveOperation::Rebase);
        match outcome {
            Ok(_) if stopped => Err(GitServiceError::RebaseStopped),
            Ok(_) => Ok(RebaseResult::Success),
            Err(err) if stopped => {
                let (conflicts, message) = self.conflicts_after(err).await?;
                Ok(RebaseResult::Conflict { conflicts, message })
            }
            Err(err) => Err(err.into()),
        }
    }

    /// Aborts the merge or rebase in progress. `aborted` is false when there
    /// was none; git's refusal to abort one is an error.
    pub async fn abort(&self) -> Result<AbortResult, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        let git_dir = self.git_dir().await?;
        let args = match operation_in(&git_dir).await {
            Some(ActiveOperation::Merge) => argv!["merge", "--abort"],
            Some(ActiveOperation::Rebase) => argv!["rebase", "--abort"],
            None => return Ok(AbortResult { aborted: false }),
        };
        self.git(args).await?;
        Ok(AbortResult { aborted: true })
    }
}

/// Reads the merge or rebase state git keeps under `git_dir`.
pub(super) async fn operation_in(git_dir: &Path) -> Option<ActiveOperation> {
    let apply_dir = git_dir.join("rebase-apply");
    // `git am` keeps its state there too, marked with `applying`.
    let rebasing = exists(&git_dir.join("rebase-merge")).await
        || (exists(&apply_dir).await && !exists(&apply_dir.join("applying")).await);
    // A rebase that stops on a merge commit leaves `MERGE_HEAD` too.
    if rebasing {
        return Some(ActiveOperation::Rebase);
    }
    exists(&git_dir.join("MERGE_HEAD"))
        .await
        .then_some(ActiveOperation::Merge)
}

/// Whether a rebase stopped on a conflict in a pick or a merge that nobody has
/// committed since. A fixup, or a merge without an original commit, is left
/// for git to conclude.
async fn stopped_before_commit(git_dir: &Path) -> bool {
    exists(&git_dir.join("REBASE_HEAD")).await
        && exists(&git_dir.join("MERGE_MSG")).await
        && !exists(&git_dir.join("rebase-merge/amend")).await
}

async fn exists(path: &Path) -> bool {
    tokio::fs::try_exists(path).await.unwrap_or(false)
}

#[cfg(test)]
#[path = "operation_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "continue_rebase_tests.rs"]
mod continue_rebase_tests;
