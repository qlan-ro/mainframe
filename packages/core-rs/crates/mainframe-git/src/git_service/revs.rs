//! Revision queries: merge bases, the base branch, and commits by date.

use super::{
    DetectedBaseBranch, END_OF_OPTIONS, GitExec, GitExecError, GitService, GitServiceError,
};

impl<E: GitExec> GitService<E> {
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
