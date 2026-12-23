//! Push, and choosing the remote and the branch there that it updates.

use mainframe_types::git::PushResult;

use super::{END_OF_OPTIONS, GitExec, GitService, GitServiceError};
use crate::git_exec::GitExecError;
use crate::git_parse::{PushConfig, without_url_credentials};
use crate::project_lock::acquire_project_lock;

impl<E: GitExec> GitService<E> {
    /// The branch HEAD points at. Unlike [`Self::current_branch`], which names
    /// a detached HEAD by its ref, this fails with
    /// [`GitServiceError::NotOnBranch`]: an empty or guessed name would turn
    /// the push refspec into `:` (every matching branch) or an old branch tip.
    async fn checked_out_branch(&self) -> Result<String, GitServiceError> {
        match self.git(argv!["symbolic-ref", "--quiet", "HEAD"]).await {
            // The full ref, because `--short` prints `heads/<name>` when a tag
            // shares the branch's name.
            Ok(out) => out
                .trim()
                .strip_prefix("refs/heads/")
                .filter(|name| !name.is_empty())
                .map(String::from)
                .ok_or(GitServiceError::NotOnBranch),
            Err(GitExecError::Failed { code: Some(1), .. }) => Err(GitServiceError::NotOnBranch),
            Err(err) => Err(err.into()),
        }
    }

    /// Pushes `branch` (default: the checked-out branch) to `remote`, a remote's
    /// name or a URL, which defaults to the one [`PushConfig::remote`] picks.
    /// See [`Self::remote_branch_for`] for the name it gets there. A branch with
    /// no configured upstream gets the pushed branch as its upstream.
    pub async fn push(
        &self,
        branch: Option<&str>,
        remote: Option<&str>,
    ) -> Result<PushResult, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        let branch = match branch {
            Some(b) if !b.is_empty() => b.to_string(),
            Some(_) => return Err(GitServiceError::NotOnBranch),
            None => self.checked_out_branch().await?,
        };
        // A failure here must not fall back to `origin`: that could publish
        // commits meant for a fork.
        let config = PushConfig::parse(&self.git(argv!["config", "--list", "-z"]).await?, &branch);
        let remote = remote
            .filter(|r| !r.is_empty())
            .unwrap_or_else(|| config.remote());
        let remote_branch = self.remote_branch_for(&branch, remote, &config).await;
        // Fully qualified, so a tag with the same name cannot make it ambiguous.
        let refspec = format!("refs/heads/{branch}:refs/heads/{remote_branch}");

        let mut args = argv!["push"];
        if config.merge.is_none() {
            args.push("--set-upstream".to_string());
        }
        args.extend(argv![END_OF_OPTIONS, remote, refspec]);
        match self.git_unbounded(args).await {
            Ok(_) => Ok(PushResult::Success {
                branch,
                remote: without_url_credentials(remote),
                remote_branch,
            }),
            Err(err)
                if err.stderr().contains("non-fast-forward")
                    || err.stderr().contains("rejected") =>
            {
                Ok(PushResult::Rejected {
                    message: err.to_string(),
                })
            }
            Err(err) => Err(err.into()),
        }
    }

    /// The branch on `remote` that a push of `branch` updates: the one a
    /// `remote.<name>.push` refspec names, the upstream when `push.default`
    /// asks for it, and otherwise the local name. An upstream with another name
    /// is not a push target by itself, because git also sets one on a branch
    /// that merely started from `origin/main`.
    async fn remote_branch_for(&self, branch: &str, remote: &str, config: &PushConfig) -> String {
        if let Some(target) = self.push_refspec_target(branch, remote).await {
            return target;
        }
        config.upstream_target(remote).unwrap_or(branch).to_string()
    }

    async fn push_refspec_target(&self, branch: &str, remote: &str) -> Option<String> {
        let out = self
            .git(argv![
                "for-each-ref",
                "--format=%(push:remotename)%00%(push:remoteref)",
                format!("refs/heads/{branch}")
            ])
            .await
            .inspect_err(|err| tracing::debug!(error = %err, "push refspec lookup failed"))
            .ok()?;
        let (push_remote, target) = out.lines().next()?.split_once('\0')?;
        let target = target.strip_prefix("refs/heads/")?;
        (push_remote == remote).then(|| target.to_string())
    }
}

#[cfg(test)]
#[path = "push_tests.rs"]
mod tests;
