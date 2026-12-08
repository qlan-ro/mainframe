//! `mainframe-git` — the git subprocess primitive, porcelain parsers, the
//! `GitService` command surface, and the per-project async lock.

#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::too_many_lines,
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "Test assertions and scenarios"
    )
)]

mod git_exec;
mod git_parse;
mod git_service;
mod project_lock;

pub use git_exec::{GitExecError, GitTimeout, exec_git};
pub use git_parse::{
    DiffEntry, GitHubRepoRef, RemoteUrl, StatusBuckets, WorktreeEntry, github_repo_from_url,
    is_not_git_repo, is_valid_repo_segment, parse_status_buckets, parse_status_lines,
    parse_worktree_list,
};
pub use git_service::{
    AbortResult, DetectedBaseBranch, GitExec, GitService, GitServiceError, RealGitExec,
};
