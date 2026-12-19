//! Revision queries: merge bases, the base branch, checkout status, and commits by date.

use mainframe_types::git::GitCheckoutStatus;

use super::{
    DetectedBaseBranch, END_OF_OPTIONS, GitExec, GitExecError, GitService, GitServiceError,
};
use crate::git_parse::{is_not_git_repo, parse_status_lines};

impl<E: GitExec> GitService<E> {
    /// Exact revision, branch, upstream counts and dirty-file count for this
    /// checkout. Returns `is_git_repo: false` for a real non-repo without
    /// hiding other errors.
    pub async fn checkout_status(&self) -> Result<GitCheckoutStatus, GitServiceError> {
        let raw = match self.status_raw().await {
            Ok(raw) => raw,
            Err(GitServiceError::Exec(err)) if is_not_git_repo(&err) => {
                return Ok(GitCheckoutStatus {
                    is_git_repo: false,
                    branch: None,
                    commit: None,
                    ahead: 0,
                    behind: 0,
                    uncommitted: 0,
                });
            }
            Err(err) => return Err(err),
        };
        let uncommitted = i64::try_from(parse_status_lines(&raw).len()).unwrap_or(i64::MAX);
        let commit = self.head_commit().await?;
        let branch = self.head_branch().await?;
        let (ahead, behind) = match branch.as_deref() {
            Some(name) => self
                .tracking_branches()
                .await?
                .into_iter()
                .find(|t| t.branch == name)
                .map_or((0, 0), |t| (t.ahead, t.behind)),
            None => (0, 0),
        };
        Ok(GitCheckoutStatus {
            is_git_repo: true,
            branch,
            commit,
            ahead,
            behind,
            uncommitted,
        })
    }

    /// Full HEAD commit hash, or `None` on an unborn branch.
    async fn head_commit(&self) -> Result<Option<String>, GitServiceError> {
        match self
            .git(argv!["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])
            .await
        {
            Ok(out) => {
                let sha = out.trim();
                Ok((!sha.is_empty()).then(|| sha.to_string()))
            }
            Err(GitExecError::Failed { code: Some(1), .. }) => Ok(None),
            Err(err) => Err(err.into()),
        }
    }

    /// Current branch name, or `None` when HEAD is detached.
    async fn head_branch(&self) -> Result<Option<String>, GitServiceError> {
        match self
            .git(argv!["symbolic-ref", "--quiet", "--short", "HEAD"])
            .await
        {
            Ok(out) => {
                let name = out.trim();
                Ok((!name.is_empty()).then(|| name.to_string()))
            }
            Err(GitExecError::Failed { code: Some(1), .. }) => Ok(None),
            Err(err) => Err(err.into()),
        }
    }

    /// The newest commit on HEAD made before `when` (any date git parses, e.g.
    /// ISO 8601); `None` when HEAD has no commit that old or no commit at all.
    pub async fn last_commit_before(&self, when: &str) -> Result<Option<String>, GitServiceError> {
        if !self.head_has_commit().await? {
            return Ok(None);
        }
        let out = self
            .git(argv!["rev-list", "-1", format!("--before={when}"), "HEAD"])
            .await?;
        let sha = out.trim();
        Ok((!sha.is_empty()).then(|| sha.to_string()))
    }

    /// `false` on an unborn branch (a repository with no commits yet).
    async fn head_has_commit(&self) -> Result<bool, GitServiceError> {
        match self
            .git(argv!["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])
            .await
        {
            Ok(_) => Ok(true),
            Err(GitExecError::Failed { code: Some(1), .. }) => Ok(false),
            Err(err) => Err(err.into()),
        }
    }

    pub async fn object_size(&self, object: &str) -> Result<u64, GitServiceError> {
        let out = self
            .git(argv!["cat-file", "-s", END_OF_OPTIONS, object])
            .await?;
        let size = out.trim();
        size.parse()
            .map_err(|_| GitServiceError::UnexpectedOutput(format!("object size {size:?}")))
    }

    pub async fn show_if_present(
        &self,
        commit: &str,
        path: &str,
    ) -> Result<Option<String>, GitServiceError> {
        let entry = self
            .git(argv![
                "ls-tree",
                "--full-tree",
                END_OF_OPTIONS,
                commit,
                "--",
                format!(":(literal){path}")
            ])
            .await?;
        if entry.is_empty() {
            return Ok(None);
        }
        self.show(&format!("{commit}:{path}")).await.map(Some)
    }

    pub async fn merge_base(
        &self,
        branch1: &str,
        branch2: &str,
    ) -> Result<Option<String>, GitServiceError> {
        match self
            .git(argv!["merge-base", END_OF_OPTIONS, branch1, branch2])
            .await
        {
            Ok(out) => Ok(Some(out.trim().to_string())),
            // expected — either ref may not exist, or the two share no ancestor
            Err(_) => Ok(None),
        }
    }

    /// Tries 'main' then 'master' to find a common merge-base with HEAD.
    pub async fn detect_base_branch(&self) -> Result<Option<DetectedBaseBranch>, GitServiceError> {
        for base in ["main", "master"] {
            if let Some(sha) = self.merge_base(base, "HEAD").await? {
                return Ok(Some(DetectedBaseBranch {
                    base_branch: base.to_string(),
                    merge_base: sha,
                }));
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
#[path = "revs_tests.rs"]
mod tests;
