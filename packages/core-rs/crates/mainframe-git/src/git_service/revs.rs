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
    pub(super) async fn head_branch(&self) -> Result<Option<String>, GitServiceError> {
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

    /// The commit to compare the working tree with: HEAD, or the empty tree
    /// before the first commit.
    pub(super) async fn head_or_empty_tree(&self) -> Result<String, GitServiceError> {
        if self.head_has_commit().await? {
            return Ok("HEAD".to_string());
        }
        // Computed because a SHA-256 repository names it differently.
        let tree = self
            .git(argv!["hash-object", "-t", "tree", "/dev/null"])
            .await?;
        Ok(tree.trim().to_string())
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

    /// The repository's default branch and where HEAD left it. Tries the name
    /// `origin/HEAD` points at, then `main` and `master`, then git's own
    /// `init.defaultBranch`; `None` when HEAD shares no history with any.
    pub async fn detect_base_branch(&self) -> Result<Option<DetectedBaseBranch>, GitServiceError> {
        let origin_default = self.origin_default_branch().await;
        for base in origin_default
            .iter()
            .map(String::as_str)
            .chain(["main", "master"])
        {
            if let Some(detected) = self.base_at(base).await? {
                return Ok(Some(detected));
            }
        }
        // expected: git exits 1 when the setting is absent
        match self
            .git(argv!["config", "--get", "init.defaultBranch"])
            .await
        {
            Ok(name) => self.base_at(name.trim()).await,
            Err(_) => Ok(None),
        }
    }

    /// The branch `origin/HEAD` points at, if it still exists. git does not move
    /// `origin/HEAD` when the default branch is renamed on origin, so it can name
    /// a branch that is gone there.
    async fn origin_default_branch(&self) -> Option<String> {
        // expected: git exits 1 when `origin/HEAD` is unset
        let target = self
            .git(argv!["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"])
            .await
            .ok()?;
        let target = target.trim();
        let name = target.strip_prefix("refs/remotes/origin/")?;
        self.git(argv!["rev-parse", "--verify", "--quiet", target])
            .await
            .ok()?;
        Some(name.to_string())
    }

    /// Where HEAD left `base`. Either copy of the branch can be outdated, the
    /// local one or origin's, so this takes the merge base closest to HEAD.
    async fn base_at(&self, base: &str) -> Result<Option<DetectedBaseBranch>, GitServiceError> {
        let mut closest: Option<(u64, String)> = None;
        for prefix in ["refs/remotes/origin", "refs/heads"] {
            let Some(sha) = self.merge_base(&format!("{prefix}/{base}"), "HEAD").await? else {
                continue;
            };
            let distance = self.commits_since(&sha).await?;
            if closest.as_ref().is_none_or(|(best, _)| distance < *best) {
                closest = Some((distance, sha));
            }
        }
        Ok(closest.map(|(_, merge_base)| DetectedBaseBranch {
            base_branch: base.to_string(),
            merge_base,
        }))
    }

    async fn commits_since(&self, sha: &str) -> Result<u64, GitServiceError> {
        let out = self
            .git(argv!["rev-list", "--count", format!("{sha}..HEAD")])
            .await?;
        let count = out.trim();
        count
            .parse()
            .map_err(|_| GitServiceError::UnexpectedOutput(format!("commit count {count:?}")))
    }
}

#[cfg(test)]
#[path = "revs_tests.rs"]
mod tests;
