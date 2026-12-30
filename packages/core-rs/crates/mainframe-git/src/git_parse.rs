//! Parsers for git's porcelain output. They take the raw text a command printed
//! and never run git themselves.

use serde::{Deserialize, Serialize};

use crate::git_exec::GitExecError;

mod branch;
mod push_config;
mod remote;
mod status;
mod summary;
mod worktree;

pub use branch::{BranchList, parse_branch_list};
pub(crate) use branch::{
    BranchTracking, COMMIT_TIME_FORMAT, TRACKING_FORMAT, parse_branch_tracking, parse_commit_times,
};
pub(crate) use push_config::PushConfig;
pub(crate) use remote::without_url_credentials;
pub use remote::{
    GitHubRepoRef, RemoteUrl, github_repo_from_url, is_valid_repo_segment, parse_remote_urls,
    parse_remotes,
};
pub use status::{StatusBuckets, parse_status_buckets, parse_status_lines};
pub(crate) use status::{listed_entries, porcelain_z_entries};
pub(crate) use summary::parse_numstat_z;
pub(crate) use summary::{count_auto_merges, parse_diff_stat_summary};
pub use worktree::{WorktreeEntry, parse_worktree_list};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffEntry {
    pub status: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub old_path: Option<String>,
}

/// Whether git failed because `cwd` is not inside a repository. Callers use it
/// to skip warnings for that expected case.
pub fn is_not_git_repo(err: &GitExecError) -> bool {
    err.stderr()
        .to_ascii_lowercase()
        .contains("not a git repository")
}

/// Parses `git diff --name-status -z` output: `status\0path\0` per entry, or
/// `status\0old\0new\0` for a rename (R) or copy (C), which carries an
/// `old_path`. Paths are verbatim; the newline format C-quotes any path with
/// a non-ASCII byte, a quote, or a control character.
pub(crate) fn parse_diff_name_status_z(output: &str) -> Vec<DiffEntry> {
    let mut entries = Vec::new();
    let mut tokens = output.split('\0');
    while let Some(status) = tokens.next() {
        if status.is_empty() {
            continue;
        }
        let (status, old_path) = if status.starts_with(['R', 'C']) {
            (&status[..1], tokens.next().map(String::from))
        } else {
            (status, None)
        };
        let Some(path) = tokens.next().filter(|path| !path.is_empty()) else {
            continue;
        };
        entries.push(DiffEntry {
            status: status.to_string(),
            path: path.to_string(),
            old_path,
        });
    }
    entries
}

#[cfg(test)]
#[path = "git_parse_tests.rs"]
mod tests;
