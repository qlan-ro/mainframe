//! Pinning a fork's starting point: what `Adapter::pin_fork_point` is asked
//! and how it fails.

/// Input to `Adapter::pin_fork_point` — everything an adapter needs to pin a
/// fork's starting point without a live session. `dest_dir` is a
/// Mainframe-owned, adapter-agnostic directory the adapter may write into (the
/// Claude adapter copies the transcript there).
#[derive(Debug, Clone, PartialEq)]
pub struct ForkPinRequest {
    pub codex_home: Option<std::path::PathBuf>,
    pub source_session_id: String,
    pub cwd: String,
    pub session_file_path: Option<String>,
    pub dest_dir: String,
    /// `None` pins the parent's current end. `Some` pins the point
    /// immediately before one of the parent's user messages (fork from a
    /// message), so the fork holds everything before it and nothing after.
    pub cut: Option<ForkCut>,
}

/// Where a from-message fork ends: just before the user message the adapter's
/// own transcript knows as `vendor_message_id`. `mainframe-chat` resolves the
/// chat message id to this vendor id, so an adapter only has to locate it.
#[derive(Debug, Clone, PartialEq)]
pub struct ForkCut {
    pub vendor_message_id: String,
}

/// The `ForkPinError::PointNotFound` reason for a cut message the provider
/// transcript doesn't hold. One copy for the chat layer and every adapter, so
/// the user sees one message for one situation.
pub const FORK_CUT_NOT_FOUND_REASON: &str =
    "Couldn't find this message in the session's transcript";

/// Failure modes for `Adapter::pin_fork_point`.
#[derive(Debug, Clone, PartialEq)]
pub enum ForkPinError {
    /// This adapter has no fork mechanism (its `capabilities().fork` is `false`,
    /// or it simply never overrides the default).
    Unsupported,
    /// The parent's transcript could not be located on disk.
    TranscriptMissing,
    /// Pinning was attempted but failed (I/O error, malformed transcript, etc).
    Failed(String),
    /// The requested cut can't be placed in the provider transcript. The
    /// string is user-facing and becomes the 409 body verbatim.
    PointNotFound(String),
}
