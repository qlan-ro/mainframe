//! Submodule pointers: the commit a superproject records for a path.

use std::path::Path;

use super::{END_OF_OPTIONS, GitExec, GitService, GitServiceError};
use crate::git_exec::GitExecError;

const GITLINK_MODE: &str = "160000";

impl<E: GitExec> GitService<E> {
    /// The submodule commit `commit` records at `path`; `None` when `path` is
    /// not a submodule there.
    pub async fn submodule_at(
        &self,
        commit: &str,
        path: &str,
    ) -> Result<Option<String>, GitServiceError> {
        let out = self
            .git(argv![
                "ls-tree",
                "--full-tree",
                "-z",
                END_OF_OPTIONS,
                commit,
                "--",
                format!(":(literal){path}")
            ])
            .await?;
        // `160000 commit <sha>\t<path>`
        Ok(gitlink(&out, path, 2))
    }

    /// The commit the submodule at `path` has checked out, or the staged one
    /// when it has no checkout; `None` when `path` is not a submodule.
    pub async fn checked_out_submodule(
        &self,
        path: &str,
    ) -> Result<Option<String>, GitServiceError> {
        let out = self
            .git(argv![
                "ls-files",
                "--stage",
                "--full-name",
                "-z",
                "--",
                format!(":(top,literal){path}")
            ])
            .await?;
        // `160000 <sha> <stage>\t<path>`
        let Some(staged) = gitlink(&out, path, 1) else {
            return Ok(None);
        };
        let root = self.git(argv!["rev-parse", "--show-toplevel"]).await?;
        let checkout = Path::new(root.trim_end_matches(['\r', '\n'])).join(path);
        match self.checkout_head(&checkout).await {
            Some(head) => Ok(Some(head?)),
            None => Ok(Some(staged)),
        }
    }

    /// The commit checked out in the repository at `checkout`; `None` when
    /// there is no repository there.
    pub(super) async fn checkout_head(
        &self,
        checkout: &Path,
    ) -> Option<Result<String, GitExecError>> {
        // Without its own `.git`, git would answer for the superproject.
        if !tokio::fs::try_exists(checkout.join(".git"))
            .await
            .unwrap_or(false)
        {
            return None;
        }
        let head = self
            .git(argv!["-C", checkout.display(), "rev-parse", "HEAD"])
            .await;
        Some(head.map(|head| head.trim().to_string()))
    }
}

/// The sha in field `sha_field` of the gitlink entry for exactly `path`.
fn gitlink(listing: &str, path: &str, sha_field: usize) -> Option<String> {
    listing.split('\0').find_map(|entry| {
        let (info, entry_path) = entry.split_once('\t')?;
        if entry_path != path || !info.starts_with(GITLINK_MODE) {
            return None;
        }
        info.split(' ').nth(sha_field).map(String::from)
    })
}
