//! Staging, committing, and working-tree change counts.

use std::path::Path;

use mainframe_types::git::{WorkingStat, WorkingStatFile};
use tokio::io::AsyncReadExt;

use super::{GitExec, GitService, GitServiceError, LITERAL_PATHSPECS};
use crate::git_parse::{parse_numstat_z, porcelain_z_entries};
use crate::project_lock::acquire_project_lock;

impl<E: GitExec> GitService<E> {
    /// Stages `files`, each matched literally (a `*` in a name is not a glob).
    pub async fn stage(&self, files: &[String]) -> Result<(), GitServiceError> {
        if files.is_empty() {
            return Ok(());
        }
        let _guard = acquire_project_lock(&self.project_path).await;
        let mut args = argv![LITERAL_PATHSPECS, "add", "--"];
        args.extend_from_slice(files);
        self.git(args).await?;
        Ok(())
    }

    /// Unstages `files`, each matched literally.
    pub async fn unstage(&self, files: &[String]) -> Result<(), GitServiceError> {
        if files.is_empty() {
            return Ok(());
        }
        let _guard = acquire_project_lock(&self.project_path).await;
        let mut args = argv![LITERAL_PATHSPECS, "reset", "-q", "HEAD", "--"];
        args.extend_from_slice(files);
        self.git(args).await?;
        Ok(())
    }

    /// Commits the index and returns the new commit's full sha.
    pub async fn commit(&self, message: &str) -> Result<String, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        self.commit_locked(message).await
    }

    /// Stages every change (tracked edits, new files, and deletions) and
    /// commits. Fails with [`GitServiceError::NothingToCommit`] on a clean
    /// tree, where `git commit` itself would fail with an empty stderr.
    pub async fn commit_all(&self, message: &str) -> Result<String, GitServiceError> {
        let _guard = acquire_project_lock(&self.project_path).await;
        self.git(argv!["add", "-A"]).await?;
        if self.git(argv!["status", "--porcelain"]).await?.is_empty() {
            return Err(GitServiceError::NothingToCommit);
        }
        self.commit_locked(message).await
    }

    /// Reads the sha back from HEAD rather than from git's summary line, which
    /// reads `[detached HEAD <sha>]` on a detached HEAD.
    async fn commit_locked(&self, message: &str) -> Result<String, GitServiceError> {
        self.git(argv!["commit", "-m", message]).await?;
        Ok(self.rev_parse("HEAD").await?)
    }

    /// Per-file addition/deletion counts for the working tree (vs HEAD), plus
    /// totals. Tracked changes come from `git diff --numstat HEAD`; untracked
    /// files are line-counted directly. Binary files report 0/0.
    pub async fn working_stat(&self) -> Result<WorkingStat, GitServiceError> {
        let numstat = self.git(argv!["diff", "--numstat", "-z", "HEAD"]).await?;
        let mut files = parse_numstat_z(&numstat);

        let status = self
            .git(argv!["status", "--porcelain", "-z", "-uall"])
            .await?;
        for entry in porcelain_z_entries(&status) {
            if entry.index != '?' || entry.path.ends_with('/') {
                continue;
            }
            files.push(WorkingStatFile {
                path: entry.path.to_string(),
                additions: count_untracked_lines(&Path::new(&self.project_path).join(entry.path))
                    .await,
                deletions: 0,
            });
        }

        let total_additions = files.iter().map(|f| f.additions).sum();
        let total_deletions = files.iter().map(|f| f.deletions).sum();
        Ok(WorkingStat {
            files,
            total_additions,
            total_deletions,
        })
    }
}

/// Lines in an untracked file, read in chunks so a large file never sits in
/// memory whole; 0 for a binary (null-byte) or empty file. Lines are
/// newline-terminated, plus a final unterminated one.
async fn count_untracked_lines(path: &Path) -> i64 {
    // expected — the file may have vanished between status and read
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return 0;
    };
    let mut buf = vec![0_u8; 64 * 1024];
    let mut newlines: usize = 0;
    let mut last = None;
    loop {
        let n = match file.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => n,
            // expected — the file may be truncated or removed mid-read
            Err(_) => return 0,
        };
        let chunk = &buf[..n];
        if chunk.contains(&0) {
            return 0;
        }
        newlines += chunk.iter().filter(|&&b| b == b'\n').count();
        last = chunk.last().copied();
    }
    let unterminated = usize::from(last.is_some_and(|b| b != b'\n'));
    i64::try_from(newlines + unterminated).unwrap_or(i64::MAX)
}

#[cfg(test)]
#[path = "commit_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "staging_tests.rs"]
mod staging_tests;
