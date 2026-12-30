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
    AgreedContent, BundleFile, ChangeKind, CloneOutcome, CloneRequest, CommitSummary,
    ContinuationError, ContinuationManifest, ContinuationPayload, ContinuationResult,
    ContinuationReview, ContinuationStatus, ContinuationTarget, DestinationAdvert, FORMAT_VERSION,
    FileChange, GitNetwork, ImportedContinuation, Listing, MAX_ADVERTISED_TIPS, MAX_CAPTURE_BYTES,
    MAX_PAYLOAD_BYTES, MAX_REVIEW_ITEMS, MAX_STREAM_BYTES, PreparedContinuation, PreparedOffer,
    RemoteAddress, SourceRemote, UnseenContent, UnsupportedKind, advertise_destination,
    advertise_remote, check_out_branch, clone_folder, clone_repository, continuation_status,
    discard_continuation, fetch_destination, has_commit, import_continuation, is_branch_name,
    load_continuation, prepare_continuation, prepare_offer, read_continuation, recheck_source,
    review_checkout, source_remote, stream_length, write_continuation,
};
pub use git_exec::{GitExecError, GitTimeout, exec_git};
pub use git_parse::{
    DiffEntry, GitHubRepoRef, RemoteUrl, StatusBuckets, WorktreeEntry, github_repo_from_url,
    is_not_git_repo, is_valid_repo_segment, parse_status_buckets, parse_status_lines,
    parse_worktree_list,
};
pub use git_service::{
    AbortResult, CommitMaterial, DetectedBaseBranch, GitExec, GitService, GitServiceError,
    ListedFile, RealGitExec, WorkingTree,
};
