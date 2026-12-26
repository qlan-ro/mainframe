//! Branch listing and branch mutations.

use std::collections::HashMap;
use std::path::Path;

use mainframe_types::git::{BranchInfo, BranchListResult, DeleteBranchResult};

use super::{END_OF_OPTIONS, GitExec, GitService, GitServiceError};
use crate::git_exec::GitExecError;
use crate::git_parse::{
    BranchTracking, COMMIT_TIME_FORMAT, TRACKING_FORMAT, parse_branch_tracking, parse_commit_times,
    parse_remotes, parse_worktree_list,
};
use crate::project_lock::acquire_project_lock;

/// Linked worktrees, keyed by the branch each has checked out: (directory name, path).
struct Worktrees {
    dir_by_branch: HashMap<String, (String, String)>,
    /// Directory names in `git worktree list` order, without duplicates.
    dir_names: Vec<String>,
}

/// `git checkout` in 2.43.0 reads `--end-of-options` as a path, so it can't guard a ref there.
fn refuse_option(reference: &str) -> Result<(), GitServiceError> {
    if reference.starts_with('-') {
        return Err(GitServiceError::InvalidRef(reference.to_string()));
    }
    Ok(())
}

impl<E: GitExec> GitService<E> {
    pub async fn branches(&self) -> Result<BranchListResult, GitServiceError> {
        let info = self.branch_info(true).await?;
        let mut tracking: HashMap<String, BranchTracking> = self
            .tracking_branches()
            .await?
            .into_iter()
            .map(|t| (t.branch.clone(), t))
            .collect();
        let worktrees = self.worktrees().await;
        let commit_times = self.commit_times().await;

        let mut local = Vec::new();
        let mut remote = Vec::new();
        for name in info.all {
            if let Some(remote_name) = name.strip_prefix("remotes/") {
                // Skip the `remotes/<remote>/HEAD` pointer.
                if !name.ends_with("/HEAD") {
                    remote.push(remote_name.to_string());
                }
                continue;
            }
            let (upstream, ahead, behind) = match tracking.remove(&name) {
                Some(t) => (Some(t.upstream), Some(t.ahead), Some(t.behind)),
                None => (None, None, None),
            };
            let checked_out = worktrees.dir_by_branch.get(&name).cloned();
            local.push(BranchInfo {
                current: name == info.current,
                tracking: upstream,
                ahead,
                behind,
                worktree: checked_out.as_ref().map(|(dir, _)| dir.clone()),
                worktree_path: checked_out.map(|(_, path)| path),
                last_commit_at: commit_times.get(&name).copied(),
                name,
            });
        }

        let active_operation = self.active_operation().await;
        let operation_branches = match active_operation {
            Some(operation) => self.operation_branches(operation, &info.current).await,
            None => None,
        };
        Ok(BranchListResult {
            current: info.current,
            local,
            remote,
            worktrees: worktrees.dir_names,
            active_operation,
            operation_branches,
        })
    }

    /// Every local branch with a live upstream, in branch-name order.
    pub(super) async fn tracking_branches(&self) -> Result<Vec<BranchTracking>, GitExecError> {
        let out = self
            .git(argv!["for-each-ref", TRACKING_FORMAT, "refs/heads"])
            .await?;
        Ok(parse_branch_tracking(&out))
    }

    /// Each local branch's last commit time; empty when git cannot say, since
    /// the list is still useful without it.
    async fn commit_times(&self) -> HashMap<String, i64> {
        match self
            .git(argv!["for-each-ref", COMMIT_TIME_FORMAT, "refs/heads"])
            .await
        {
            Ok(output) => parse_commit_times(&output),
            Err(err) => {
                tracing::debug!(error = %err, "branch commit times unavailable");
                HashMap::new()
            }
        }
    }

    /// Linked worktrees; empty when `git worktree list` fails.
    async fn worktrees(&self) -> Worktrees {
        let mut worktrees = Worktrees {
            dir_by_branch: HashMap::new(),
            dir_names: Vec::new(),
        };
        let output = match self.git(argv!["worktree", "list", "--porcelain"]).await {
            Ok(output) => output,
            Err(err) => {
                tracing::debug!(error = %err, "git worktree list failed");
                return worktrees;
            }
        };
        // The first entry is the main worktree.
        for entry in parse_worktree_list(&output).into_iter().skip(1) {
            let Some(branch) = entry.branch else {
                continue;
            };
            let dir_name = Path::new(&entry.path)
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default();
            let branch = branch.strip_prefix("refs/heads/").unwrap_or(&branch);
            worktrees
                .dir_by_branch
                .insert(branch.to_string(), (dir_name.clone(), entry.path.clone()));
            if !worktrees.dir_names.contains(&dir_name) {
                worktrees.dir_names.push(dir_name);
            }
        }
        worktrees
    }

    /// Checks out `branch`. A remote ref such as `origin/feat/foo` checks out
    /// (creating if needed) the local branch `feat/foo` tracking it.
    pub async fn checkout(&self, branch: &str) -> Result<(), GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        if let Some((remote, local_name)) = branch.split_once('/')
            && !remote.is_empty()
            && !local_name.is_empty()
            && parse_remotes(&self.git(argv!["remote"]).await?).contains(&remote.to_string())
        {
            let created = self
                .git(argv!["checkout", "--track", "-b", local_name, branch])
                .await;
            match created {
                Ok(_) => return Ok(()),
                Err(err) if err.stderr().contains("already exists") => {
                    return self.switch_to(local_name).await;
                }
                Err(err) => return Err(err.into()),
            }
        }
        self.switch_to(branch).await
    }

    async fn switch_to(&self, branch: &str) -> Result<(), GitServiceError> {
        refuse_option(branch)?;
        self.git(argv!["checkout", branch, "--"]).await?;
        Ok(())
    }

    pub async fn create_branch(
        &self,
        name: &str,
        start_point: Option<&str>,
    ) -> Result<(), GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        let mut args = argv!["checkout", "-b", name];
        if let Some(start_point) = start_point {
            refuse_option(start_point)?;
            if self.is_other_remote_branch(name, start_point).await {
                args.push("--no-track".to_string());
            }
            args.push(start_point.to_string());
        }
        self.git(args).await?;
        Ok(())
    }

    /// Whether `start_point` is a remote branch with a name other than `name`.
    /// git would make it the upstream of a branch created from it, so pulls and
    /// pushes of `name` would go to that other branch.
    pub async fn is_other_remote_branch(&self, name: &str, start_point: &str) -> bool {
        let resolved = self
            .git(argv![
                "rev-parse",
                "--symbolic-full-name",
                "--verify",
                END_OF_OPTIONS,
                start_point
            ])
            .await;
        // expected: creating the branch reports a start point that does not resolve
        let Ok(full_name) = resolved else {
            return false;
        };
        let Some(remote_ref) = full_name.trim().strip_prefix("refs/remotes/") else {
            return false;
        };
        let remotes = match self.git(argv!["remote"]).await {
            Ok(out) => parse_remotes(&out),
            Err(err) => {
                tracing::debug!(error = %err, "git remote failed");
                Vec::new()
            }
        };
        !remotes
            .iter()
            .any(|remote| remote_ref == format!("{remote}/{name}"))
    }

    /// Renames a local branch. The branch on the remote keeps the old name, so an
    /// upstream of that name is dropped: the next push creates the new name there
    /// and tracks it.
    pub async fn rename_branch(
        &self,
        old_name: &str,
        new_name: &str,
    ) -> Result<(), GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        self.git(argv!["branch", "-m", END_OF_OPTIONS, old_name, new_name])
            .await?;
        if old_name != new_name {
            self.drop_upstream_named(old_name, new_name).await;
        }
        Ok(())
    }

    /// Unsets `branch`'s upstream if its name on the remote is `upstream_name`.
    /// `branch.<name>.remote` stays, unlike with `git branch --unset-upstream`,
    /// so the next push still goes to the same remote.
    async fn drop_upstream_named(&self, upstream_name: &str, branch: &str) {
        let key = format!("branch.{branch}.merge");
        // expected: git exits 1 when the branch has no upstream
        let Ok(merge) = self.git(argv!["config", "--get", &key]).await else {
            return;
        };
        if merge.trim() != format!("refs/heads/{upstream_name}") {
            return;
        }
        // The rename itself succeeded, so this does not fail it.
        if let Err(err) = self.git(argv!["config", "--unset-all", &key]).await {
            tracing::warn!(error = %err, "unsetting the old upstream after a branch rename failed");
        }
    }

    /// Deletes a local branch, or with `is_remote` a `<remote>/<branch>` ref on
    /// its remote.
    pub async fn delete_branch(
        &self,
        name: &str,
        force: bool,
        is_remote: bool,
    ) -> Result<DeleteBranchResult, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        if is_remote {
            let Some((remote, branch)) = name
                .split_once('/')
                .filter(|(remote, branch)| !remote.is_empty() && !branch.is_empty())
            else {
                return Err(GitServiceError::InvalidRemoteBranch(name.to_string()));
            };
            self.git_unbounded(argv!["push", "--delete", END_OF_OPTIONS, remote, branch])
                .await?;
            return Ok(DeleteBranchResult::Success);
        }
        let flag = if force { "-D" } else { "-d" };
        match self.git(argv!["branch", flag, END_OF_OPTIONS, name]).await {
            Ok(_) => Ok(DeleteBranchResult::Success),
            Err(err) if err.stderr().contains("not fully merged") => {
                Ok(DeleteBranchResult::NotMerged {
                    message: err.to_string(),
                })
            }
            Err(err) if err.stderr().contains("used by worktree") => {
                Ok(DeleteBranchResult::IsCurrent {
                    message: "Cannot delete the currently checked-out branch".to_string(),
                })
            }
            Err(err) => Err(err.into()),
        }
    }
}

#[cfg(test)]
#[path = "branches_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "detached_tests.rs"]
mod detached_tests;

#[cfg(test)]
#[path = "rename_tests.rs"]
mod rename_tests;
