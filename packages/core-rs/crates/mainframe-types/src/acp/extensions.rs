//! Mainframe metadata and custom notification payloads, opaque to generic ACP clients.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
mod capabilities;
mod history;
mod prompt;
mod replay;
mod retry;
mod session_setup;
mod turn;
mod turn_completion;
use crate::adapter::ControlResponse;
use crate::chat::{DiffHunk, QueuedMessageRef};
pub use capabilities::{
    BINARY_HISTORY_FRAMES_OPT_IN_KEY, COMPACTION_PROGRESS_OPT_IN_KEY, COMPRESSED_REPLAY_OPT_IN_KEY,
    CursorParams, GATE_RESOLVED_OPT_IN_KEY, HEARTBEAT_OPT_IN_KEY, LAZY_TOOL_IMAGES_OPT_IN_KEY,
    MainframeCapabilities, QUEUED_PROMPTS_OPT_IN_KEY, REPLAY_RESULT_PREVIEWS_OPT_IN_KEY,
    RESYNC_OPT_IN_KEY, RETRY_MARKERS_OPT_IN_KEY, REVISION_CURSORS_OPT_IN_KEY, RevisionCursor,
    TRANSCRIPT_CLEARED_OPT_IN_KEY,
};
pub use history::*;
pub use prompt::*;
pub use replay::*;
pub use retry::*;
pub use session_setup::*;
pub use turn::*;
pub use turn_completion::*;

/// The `_meta` key every extension value below is namespaced under.
pub const MAINFRAME_META_NAMESPACE: &str = "_mainframe.dev";

/// The CLI's own context-occupancy percentage, riding a `usage_update`'s
/// `_meta["_mainframe.dev"]`. Not derivable from `used`/`size`: the CLI
/// accounts for its usable-window buffer (autocompact headroom), and clients
/// that guessed from catalog windows historically pinned the meter at 100%.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageMeta {
    pub percentage: f64,
}

/// Display-fidelity payload riding every encoded item's
/// `_meta["_mainframe.dev"]` (desktop-cutover pass): the legacy
/// `DisplayMessage` context the core ACP item grammar has no field for.
/// Generic ACP clients ignore it; the Mainframe client reaggregates items
/// into per-container messages from `container_id` and renders timestamps,
/// attachments, cost, and error/system framing from the rest.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ItemMeta {
    /// Native tool identity for result lookup and transcript actions.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_tool_call_id: Option<String>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::tool_call_timing::deserialize_optional"
    )]
    pub tool_call_timing: Option<crate::tool_call_timing::ToolCallTiming>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command_execution: Option<crate::command_execution::CommandExecutionMetadata>,
    /// The containing `DisplayMessage.timestamp` (ISO-8601).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<String>,
    /// The containing `DisplayMessage.id` — the reaggregation key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub container_id: Option<String>,
    /// Subagent attribution: the launching Task tool call's id.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_tool_call_id: Option<String>,
    /// Container refinement beyond user/agent roles (message items only).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<ItemContainerKind>,
    /// An error container's message (`DisplayNode::Error`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_text: Option<String>,
    /// A system container's skill-load record (`LeafContent::SkillLoaded`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skill_loaded: Option<SkillLoadedMeta>,
    /// True when the system container carries a compaction marker.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_compacted: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compaction: Option<crate::compaction::CompactionMetadata>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub actionable: Option<bool>,
    /// The divider a provider switch (or context reset) opens a segment with.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider_switch: Option<crate::segment::ProviderSwitchMarker>,
    /// The containing display message's metadata, passed through verbatim.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message_meta: Option<HashMap<String, Value>>,
    /// Tool-group membership uses the first member's native ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group_id: Option<String>,
    /// True on the tool-call item that represents a subagent task group —
    /// its `title` is the task description, not a tool name.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subagent: Option<bool>,
    /// On a failed tool call: it never ran, because it was refused (#563).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_denied: Option<bool>,
    /// On a sub-agent card: it has more steps than the preview it carries.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subagent_earlier_steps: Option<bool>,
    /// The turn the item belongs to (#467).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn: Option<TurnItemMeta>,
    /// True only on the item the partial-message overlay currently backs.
    /// Drops through the same diff as the committing
    /// text, or the item is cleared on abort; clients drive per-part
    /// streaming status from this, never from position.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub streaming: Option<bool>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::transcript_presentation::deserialize_sources"
    )]
    pub presentation_sources: Option<crate::transcript_presentation::PresentationSources>,
}

/// [`ItemMeta::kind`] — `user`/`agent` ride the item role; these mark the
/// containers the role pair cannot express.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ItemContainerKind {
    System,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillLoadedMeta {
    pub skill_name: String,
    pub path: String,
    pub content: String,
}

/// `api_retry` modeled as a content-replacing patch plus this marker,
/// riding a message/tool-call upsert's `_meta["_mainframe.dev"]`
/// alongside the replaced `content` — never a distinct lifecycle frame.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RetryMarker {
    pub attempt: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Queued-prompt state: an ordinary accepted prompt's
/// `PromptResponse._meta["_mainframe.dev"]` carries this while the prompt
/// waits for its turn. No `queue.*` frame family exists on the facade.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueuedPromptState {
    pub position: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
}

/// The rich permission answer: today's `ControlResponse`
/// semantics (input mutation, suggestion rules, execution mode, clear
/// context), reused verbatim per the single-canonical-type rule rather than
/// redefined for the facade. Rides `RequestPermissionResponse._meta
/// ["_mainframe.dev"]` alongside the plain `{outcome, optionId}` answer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RichPermissionAnswer {
    pub control_response: ControlResponse,
}

/// The fidelity payload a `diff` tool-call content entry carries in its own
/// `_meta["_mainframe.dev"]`: the legacy display
/// pipeline's structured hunks plus the full before/after file text —
/// neither survives a round trip through git-patch text (the full files
/// aren't in it at all), and the desktop Edit/Write cards consume exactly
/// this shape (`mapToolResult`). Generic ACP clients ignore it and render
/// the sibling `patch` text.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StructuredDiff {
    pub structured_patch: crate::shared_slice::SharedSlice<DiffHunk>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original_file: Option<crate::shared_str::SharedStr>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub modified_file: Option<crate::shared_str::SharedStr>,
}

/// Params for the daemon's custom `_mainframe.dev/heartbeat` notification.
/// `sequence` lets a client detect a gap (a jump larger than one) and resume
/// instead of heuristically refetching.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeartbeatParams {
    pub sequence: u64,
}

/// `_mainframe.dev/compaction`'s params: live compaction progress for a
/// session (`chat.compacting`/`chat.compactDone`'s facade successor). The
/// transcript's durable compaction marker rides `ItemMeta::is_compacted`;
/// this notification only drives the in-flight indicator.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompactionParams {
    pub session_id: String,
    pub phase: CompactionWirePhase,
}

/// `_mainframe.dev/queue_state`'s params: the FULL queued-prompt snapshot
/// for a session, pushed on every queue change and after each resume. A
/// snapshot (never a delta) so a reconnecting client cannot hold stale
/// queued turns — the facade successor to the `message.queued.*` family.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueStateParams {
    pub session_id: String,
    pub refs: Vec<QueuedMessageRef>,
}

/// `_mainframe.dev/transcript_cleared`'s params: the server wiped the
/// session's transcript (plan-mode clear-context) — a client re-resumes so
/// its accumulator converges with the emptied history.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptClearedParams {
    pub session_id: String,
}

/// `_mainframe.dev/session_detach`'s params: the client is dropping this
/// session's live stream (D2 — façade attachment follows the active
/// thread). The daemon forgets the session's stream state and any pending
/// gates for it on this connection, the same teardown `ChatEnded` already
/// does; switching back re-attaches through `session/resume`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDetachParams {
    pub session_id: String,
}

/// `_mainframe.dev/resync`'s params: the chat's cache was rebuilt from the
/// transcript under ids an attached session may not hold. Raised when
/// `do_load_chat` repopulates the cache and the
/// result differs from what was there, or when a resume delivery fails after
/// its reply (`fail_resume`, at most once per failure streak). Cache
/// retention alone never raises it — there is no per-chat cap. Distinct from
/// `transcript_cleared`: reusing that notification would
/// blank the thread before the replay lands, where `resync` re-resumes with
/// no reducer wipe.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResyncParams {
    pub session_id: String,
}

/// The `_meta["_mainframe.dev"]` key `create_update` stamps on an item's
/// complete first frame, live or replayed — nothing else
/// carries it, so its presence exactly means "this frame is the item's
/// complete first state".
pub const ITEM_CREATED_META_KEY: &str = "created";

/// [`CompactionParams::phase`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CompactionWirePhase {
    Started,
    Reset,
    Done,
}

/// Params for the daemon's custom `_mainframe.dev/gate_resolved` notification:
/// pushed to every attached connection still holding the
/// gate when it resolves elsewhere — another facade client's answer, a
/// legacy-surface answer, or the CLI cancelling it — so a pending gate clears
/// immediately instead of on the next resume. `requestId` is the JSON-RPC id
/// the gate's `session/request_permission` traveled under (`gate-{id}`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GateResolvedParams {
    pub session_id: String,
    pub request_id: String,
}

/// The marker a truncated tool-result text block carries in its own
/// `_meta["_mainframe.dev"]`: the legacy display
/// pipeline's `truncated`/`fullBytes` pair (`truncate_tool_content`), which
/// the joined content text cannot express — clients use it to offer the
/// on-demand full-output fetch (`GET /api/chats/{id}/tool-result/{toolUseId}`),
/// the same affordance the legacy dialect's `ToolCallResult` carries inline.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TruncationMarker {
    pub truncated: bool,
    pub full_bytes: i64,
}
