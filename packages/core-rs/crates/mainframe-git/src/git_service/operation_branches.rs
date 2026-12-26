//! Names the two branches of a merge or rebase that git has not finished.

use std::path::Path;

use mainframe_types::git::{ActiveOperation, OperationBranches};

use super::{GitExec, GitService};

async fn read_line(path: &Path) -> Option<String> {
    let text = tokio::fs::read_to_string(path).await.ok()?;
    let line = text.lines().next()?.trim();
    (!line.is_empty()).then(|| line.to_string())
}

/// The branch in git's own message, such as `Merge branch 'main' of host:repo`.
fn merged_name(message: &str) -> Option<String> {
    let (_, rest) = message
        .strip_prefix("Merge ")
        .filter(|rest| !rest.starts_with("branches "))?
        .split_once('\'')?;
    let (name, _) = rest.split_once('\'')?;
    Some(name.to_string())
}

impl<E: GitExec> GitService<E> {
    /// `None` when git's files don't say, since the operation is shown without it too.
    pub(super) async fn operation_branches(
        &self,
        operation: Option<ActiveOperation>,
        current: &str,
    ) -> Option<OperationBranches> {
        let operation = operation?;
        let git_dir = self.git_dir().await.ok()?;
        match operation {
            ActiveOperation::Merge => {
                let message = read_line(&git_dir.join("MERGE_MSG")).await;
                let from = match message.as_deref().and_then(merged_name) {
                    Some(name) => name,
                    None => self.commit_name(&git_dir.join("MERGE_HEAD")).await?,
                };
                let into = current.to_string();
                Some(OperationBranches { from, into })
            }
            ActiveOperation::Rebase => {
                for state in ["rebase-merge", "rebase-apply"].map(|dir| git_dir.join(dir)) {
                    let Some(head) = read_line(&state.join("head-name")).await else {
                        continue;
                    };
                    let from = head.strip_prefix("refs/heads/")?.to_string();
                    let into = self.commit_name(&state.join("onto")).await?;
                    return Some(OperationBranches { from, into });
                }
                None
            }
        }
    }

    /// A branch at the commit in `file`, a local one first, or the short commit hash.
    async fn commit_name(&self, file: &Path) -> Option<String> {
        let commit = read_line(file).await?;
        let points_at = format!("--points-at={commit}");
        let refs = self
            .git(argv![
                "for-each-ref",
                points_at,
                "--format=%(refname:short)",
                "refs/heads",
                "refs/remotes"
            ])
            .await
            .unwrap_or_default();
        Some(match refs.lines().next() {
            Some(name) => name.to_string(),
            None => commit.chars().take(7).collect(),
        })
    }
}
