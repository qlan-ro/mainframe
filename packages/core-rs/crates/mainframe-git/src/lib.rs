//! `mainframe-git` — the git subprocess primitive, porcelain parsers, the
//! `GitService` command surface, the per-project async lock, and the
//! one-time session continuation transport.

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

mod continuation;
mod git_exec;
mod git_parse;
mod git_service;
mod project_lock;

pub use continuation::{
    ChangeKind, CommitSummary, ContinuationError, ContinuationManifest, ContinuationPayload,
    ContinuationResult, ContinuationReview, ContinuationStatus, ContinuationTarget,
    DestinationAdvert, FORMAT_VERSION, FileChange, ImportedContinuation, Listing,
    MAX_ADVERTISED_TIPS, MAX_CAPTURE_BYTES, MAX_PAYLOAD_BYTES, MAX_REVIEW_ITEMS,
    PreparedContinuation, advertise_destination, continuation_status, discard_continuation,
    import_continuation, prepare_continuation, recheck_source, review_checkout,
};
pub use git_exec::{GitExecError, GitTimeout, exec_git};
pub use git_parse::{
    DiffEntry, GitHubRepoRef, RemoteUrl, StatusBuckets, WorktreeEntry, github_repo_from_url,
    is_not_git_repo, is_valid_repo_segment, parse_status_buckets, parse_status_lines,
    parse_worktree_list,
};
pub use git_service::{
    AbortResult, DetectedBaseBranch, GitExec, GitService, GitServiceError, RealGitExec,
};
