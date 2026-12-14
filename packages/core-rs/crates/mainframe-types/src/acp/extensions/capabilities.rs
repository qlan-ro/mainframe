use serde::{Deserialize, Serialize};

/// Mainframe's agent-capabilities extension, advertised in `initialize`'s
/// response under `capabilities._meta["_mainframe.dev"]`. Generic ACP clients
/// see none of these keys and degrade gracefully.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MainframeCapabilities {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rich_permission_answers: Option<bool>,
    /// Whether `_mainframe.dev/queue_state`, and the held draft on a
    /// withdrawn prompt's `-32800`, are available to a connection that opts
    /// in with [`QUEUED_PROMPTS_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub queued_prompts: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry_markers: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heartbeat_interval_ms: Option<i64>,
    /// Whether `create_update` stamps [`super::ITEM_CREATED_META_KEY`] on an item's
    /// complete first frame — a client gates its strict
    /// accumulator mode on this rather than assuming it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub item_creation_markers: Option<bool>,
    /// When true, item streaming markers describe top-level text/thinking overlays; an absent/false marker means no overlay.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub authoritative_item_streaming: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision_cursors: Option<bool>,
    /// Whether a full `session/resume` replay sends tool results older than
    /// the newest containers as previews carrying the truncation marker, for
    /// a connection that opted in with [`REPLAY_RESULT_PREVIEWS_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replay_result_previews: Option<bool>,
    /// Whether a `session/resume` replay can travel as
    /// `_mainframe.dev/replay_batch` notifications (zlib-deflated JSON in
    /// base64) for a connection that opted in with
    /// [`COMPRESSED_REPLAY_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compressed_replay: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub windowed_history: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_search: Option<bool>,
    /// Whether `_mainframe.dev/history_around` is available.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_around: Option<bool>,
    /// Whether `history_around` honours `includeDescendants`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_around_descendants: Option<bool>,
    /// Whether `_mainframe.dev/history_trim` is available.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub history_trim: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lazy_tool_images: Option<bool>,
    /// Whether history responses (`history_page`, `history_around`,
    /// `subagent_history_page`) can carry their updates as binary WebSocket
    /// frames for a connection that opted in with
    /// [`BINARY_HISTORY_FRAMES_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_history_frames: Option<bool>,
    /// Present (`true`) only in the reply to an `initialize` that opted in
    /// with [`super::TURN_ROWS_OPT_IN_KEY`]: the facade then sends turn rows
    /// (`_mainframe.dev/turn_rows`, `_mainframe.dev/turn_update`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn_rows: Option<bool>,
    /// Whether `_mainframe.dev/gate_resolved` is available, to a connection
    /// that opts in with [`GATE_RESOLVED_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gate_resolved: Option<bool>,
    /// Whether `_mainframe.dev/compaction` is available, to a connection that
    /// opts in with [`COMPACTION_PROGRESS_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compaction_progress: Option<bool>,
    /// Whether `_mainframe.dev/resync` is available, to a connection that opts
    /// in with [`RESYNC_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resync: Option<bool>,
    /// Whether `_mainframe.dev/transcript_cleared` is available, to a
    /// connection that opts in with [`TRANSCRIPT_CLEARED_OPT_IN_KEY`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transcript_cleared: Option<bool>,
}

/// The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to
/// `true` to opt into revision-versioned resume cursors. Absent
/// or `false` keeps the connection on item cursors only, even when
/// [`MainframeCapabilities::revision_cursors`] advertises
/// server support.
pub const REVISION_CURSORS_OPT_IN_KEY: &str = "revisionCursors";

/// The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to
/// `true` to receive replay result previews. Absent or
/// `false` keeps every replayed tool result full,
/// even when [`MainframeCapabilities::replay_result_previews`] advertises
/// server support.
pub const REPLAY_RESULT_PREVIEWS_OPT_IN_KEY: &str = "replayResultPreviews";

/// The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to
/// `true` to receive resume replays as compressed batches.
/// Absent or `false` keeps the per-update replay,
/// even when [`MainframeCapabilities::compressed_replay`] advertises server
/// support.
pub const COMPRESSED_REPLAY_OPT_IN_KEY: &str = "compressedReplay";

/// The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to
/// `true` to receive history responses with their compressed batches as
/// binary frames instead of base64 inside the JSON. Absent or `false` keeps
/// the `batches` (or `updates`) form exactly as it was.
pub const BINARY_HISTORY_FRAMES_OPT_IN_KEY: &str = "binaryHistoryFrames";

/// The `initialize` request `capabilities._meta["_mainframe.dev"]` key a
/// client sets to `true` to receive `_mainframe.dev/heartbeat` every
/// [`MainframeCapabilities::heartbeat_interval_ms`]. Absent or `false` sends
/// none, so a client must not arm a heartbeat watchdog without it.
pub const HEARTBEAT_OPT_IN_KEY: &str = "heartbeat";

/// The `initialize` request `capabilities._meta["_mainframe.dev"]` key a
/// client sets to `true` to receive tool images by reference.
pub const LAZY_TOOL_IMAGES_OPT_IN_KEY: &str = "lazyToolImages";

/// The `initialize` request `capabilities._meta["_mainframe.dev"]` keys for
/// Mainframe's own notifications. Each notification reaches only a connection
/// that set its key to `true`; a plain ACP client receives none of them.
/// `_mainframe.dev/queue_state`, and the draft a withdrawn queued prompt's
/// `-32800` carries.
pub const QUEUED_PROMPTS_OPT_IN_KEY: &str = "queuedPrompts";
/// `_mainframe.dev/retry_status`. The retry marker in item `_meta` needs no key.
pub const RETRY_MARKERS_OPT_IN_KEY: &str = "retryMarkers";
/// `_mainframe.dev/gate_resolved`. Without it, a gate resolved elsewhere is
/// withdrawn with the standard `$/cancel_request`.
pub const GATE_RESOLVED_OPT_IN_KEY: &str = "gateResolved";
/// `_mainframe.dev/compaction`.
pub const COMPACTION_PROGRESS_OPT_IN_KEY: &str = "compactionProgress";
/// `_mainframe.dev/resync`.
pub const RESYNC_OPT_IN_KEY: &str = "resync";
/// `_mainframe.dev/transcript_cleared`.
pub const TRANSCRIPT_CLEARED_OPT_IN_KEY: &str = "transcriptCleared";

/// The replay boundary a revision-cursor `session/resume` reply returns and
/// the `_mainframe.dev/cursor` notification advances. `epoch`
/// identifies the log generation — `TranscriptCleared`, `Resync`,
/// compaction, and a tool-call vanish each rotate it, which invalidates
/// every cursor from the prior epoch. `revision` is the daemon's monotonic
/// per-chat counter. Mirrors `packages/types/src/acp/extensions.ts`'
/// `RevisionCursorSchema`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionCursor {
    pub epoch: String,
    pub revision: u64,
}

/// `_mainframe.dev/cursor`'s params: the replay boundary a
/// reconnecting client now holds every change through. Rides the
/// per-session throttle FIFO after the frames of the display revision it
/// describes, so receiving it means the client holds every change up to
/// and including `revision`. Sent only to connections that opted into
/// revision cursors via [`REVISION_CURSORS_OPT_IN_KEY`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CursorParams {
    pub session_id: String,
    pub epoch: String,
    pub revision: u64,
}
