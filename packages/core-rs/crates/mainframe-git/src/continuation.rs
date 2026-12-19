//! Moves an idle session's Git state to another machine once: the exact
//! `HEAD`, unpushed commits, the staged index and further working-tree edits,
//! including deletions and new non-ignored files. The source exports a bounded
//! Git bundle; the destination imports it into a new detached worktree.
//!
//! Neither side pushes, clones, runs hooks or changes existing files or refs.
//! Ignored files, config, credentials, symlinks, submodules and filtered paths
//! never travel. Callers pass trusted roots and move IDs.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::git_exec::GitExecError;

mod bundle;
mod capture;
mod exec;
mod export;
mod guard;
mod import;
mod receive;
mod repo;
mod review;
mod target;

#[cfg(test)]
#[path = "continuation_reject_tests.rs"]
mod reject_tests;
#[cfg(test)]
mod test_support;
#[cfg(test)]
#[path = "continuation_tests.rs"]
mod tests;

pub use export::{advertise_destination, prepare_continuation, recheck_source, review_checkout};
pub use import::{continuation_status, discard_continuation, import_continuation};

/// The largest bundle either side accepts.
pub const MAX_PAYLOAD_BYTES: usize = 16 * 1024 * 1024;
/// The most working-tree bytes a capture hashes before it gives up.
pub const MAX_CAPTURE_BYTES: u64 = 64 * 1024 * 1024;
/// The most destination branch tips used to find a common ancestor.
pub const MAX_ADVERTISED_TIPS: usize = 256;
/// The most commits, ignored paths or changed files listed in a review.
pub const MAX_REVIEW_ITEMS: usize = 200;
pub const FORMAT_VERSION: u32 = 1;

/// Commits the destination already has; the source cuts its bundle at one of them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DestinationAdvert {
    pub object_format: String,
    pub tips: Vec<String>,
}

/// The identities of everything a continuation carries. The fingerprint is a
/// SHA-256 over the other fields and is stable while the source is unchanged.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContinuationManifest {
    pub version: u32,
    pub object_format: String,
    pub base: String,
    pub head: String,
    pub index_tree: String,
    pub worktree_tree: String,
    pub index_commit: String,
    pub worktree_commit: String,
    pub fingerprint: String,
}

/// The bundle and its manifest. The bundle holds `base..worktree_commit`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContinuationPayload {
    pub manifest: ContinuationManifest,
    pub bundle: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ChangeKind {
    Added,
    Modified,
    Deleted,
    TypeChanged,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub kind: ChangeKind,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitSummary {
    pub sha: String,
    pub subject: String,
}

/// A capped list and the full count behind it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Listing<T> {
    pub items: Vec<T>,
    pub total: usize,
}

/// What the member confirms before a move. `staged` compares `HEAD` with the
/// index; `unstaged` compares the index with the working tree, where an added
/// path is a new untracked file. `ignored` lists excluded paths, directories
/// collapsed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContinuationReview {
    pub manifest: ContinuationManifest,
    pub branch: Option<String>,
    pub commits: Listing<CommitSummary>,
    pub staged: Listing<FileChange>,
    pub unstaged: Listing<FileChange>,
    pub ignored: Listing<String>,
    pub payload_bytes: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedContinuation {
    pub review: ContinuationReview,
    pub payload: ContinuationPayload,
}

/// Where the destination puts a continuation: `<repo_root>/<worktree_dir>/move-<move_id>`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ContinuationTarget {
    pub repo_root: PathBuf,
    /// Relative to `repo_root`, as in the `worktreeDir` setting.
    pub worktree_dir: String,
    /// ASCII letters, digits, `-` and `_`, at most 64 characters.
    pub move_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedContinuation {
    pub worktree_path: PathBuf,
    pub head: String,
    pub fingerprint: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum ContinuationStatus {
    Absent,
    /// A worktree of this repository at the target path that never finished importing.
    Incomplete {
        worktree_path: PathBuf,
    },
    Ready(ImportedContinuation),
}

/// Why a continuation step refused or failed. Nothing is left behind on error.
#[derive(Debug, thiserror::Error)]
pub enum ContinuationError {
    #[error("Not the top level of a Git working tree: {0}")]
    NotRepositoryRoot(PathBuf),
    #[error("Unsupported repository: {0}")]
    UnsupportedRepository(&'static str),
    #[error("The repository has no commit yet")]
    NoCommit,
    #[error("A Git operation is in progress: {0}")]
    OperationInProgress(&'static str),
    #[error("Resolve conflicted paths before moving")]
    UnmergedPaths,
    #[error("Unsupported entry {path}: {reason}")]
    UnsupportedEntry { path: String, reason: &'static str },
    #[error("Changed files total {bytes} bytes, over the {limit} byte limit")]
    CaptureTooLarge { bytes: u64, limit: u64 },
    #[error("The continuation is {bytes} bytes, over the {limit} byte limit")]
    PayloadTooLarge { bytes: usize, limit: usize },
    #[error("The destination shares no commit with this session")]
    NoCommonAncestor,
    #[error("Repositories use different object formats")]
    ObjectFormatMismatch,
    #[error("The source changed since review")]
    SourceChanged,
    #[error("The continuation does not match the reviewed fingerprint")]
    FingerprintMismatch,
    #[error("Invalid continuation: {0}")]
    InvalidPayload(String),
    #[error("Invalid continuation target: {0}")]
    InvalidTarget(&'static str),
    #[error("The continuation target already exists: {0}")]
    TargetExists(PathBuf),
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Git(#[from] GitExecError),
}

pub type ContinuationResult<T> = Result<T, ContinuationError>;
