//! Taking back the commit just made. Its changes stay staged.

use super::{GitService, GitServiceError};
use crate::project_lock::acquire_project_lock;

enum Parents {
    /// The first commit, on a branch.
    Root,
    /// The first commit without a branch: deleting HEAD would break the repository.
    DetachedRoot,
    One(String),
    Merge,
}

impl GitService {
    /// Whether [`Self::undo_commit`] can take `commit` back while it stays the newest.
    pub async fn can_undo(&self, commit: &str) -> bool {
        matches!(
            self.parents(commit).await,
            Ok(Parents::Root | Parents::One(_))
        )
    }

    /// Moves the branch to the commit before `commit`, as `git reset --soft` does; before a first
    /// commit there is none, so the branch is empty again. Refuses when `commit` is no longer the
    /// newest, when a remote has it, and when it concluded a merge, whose other side a soft reset loses.
    pub async fn undo_commit(&self, commit: &str) -> Result<(), GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        let head = self.git(argv!["rev-parse", "--verify", "HEAD"]).await?;
        if head.trim() != commit || self.working_tree().await?.active_operation.is_some() {
            return Err(GitServiceError::CommitNotNewest);
        }
        let pushed = argv![
            "for-each-ref",
            "--contains",
            commit,
            "--count=1",
            "refs/remotes"
        ];
        if !self.git(pushed).await?.trim().is_empty() {
            return Err(GitServiceError::CommitPushed);
        }
        // Naming the old value makes git refuse when a commit lands in between.
        let args = match self.parents(commit).await? {
            Parents::Merge => return Err(GitServiceError::CommitIsMerge),
            Parents::DetachedRoot => return Err(GitServiceError::CommitOnNoBranch),
            Parents::One(parent) => {
                argv!["update-ref", "-m", "undo commit", "HEAD", parent, commit]
            }
            Parents::Root => argv!["update-ref", "-m", "undo commit", "-d", "HEAD", commit],
        };
        self.git(args).await?;
        Ok(())
    }

    async fn parents(&self, commit: &str) -> Result<Parents, GitServiceError> {
        let listed = self
            .git(argv!["rev-list", "--parents", "--max-count=1", commit])
            .await?;
        let mut parents = listed.split_whitespace().skip(1);
        Ok(match (parents.next(), parents.next()) {
            (None, _) => match self.git(argv!["symbolic-ref", "-q", "HEAD"]).await {
                Ok(_) => Parents::Root,
                Err(_) => Parents::DetachedRoot,
            },
            (Some(parent), None) => Parents::One(parent.to_owned()),
            _ => Parents::Merge,
        })
    }
}
