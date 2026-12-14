//! `session/update` — the streaming notification and its `SessionUpdate`
//! payload variants. Internally tagged on `sessionUpdate`, mirroring the
//! `LeafContent`/`DaemonEvent` pattern already used in this crate
//! (`content.rs`, `events.rs`): each variant is a newtype wrapping a
//! dedicated struct, and `#[serde(rename_all = "snake_case")]` maps the Rust
//! variant name straight onto the schema's tag string (`ToolCallUpdate` →
//! `tool_call_update`).
//!
//! Scoped to the variants the chat facade's grammar (deltas, lifecycle,
//! usage, replay) needs: message/thought chunks and upserts, tool-call
//! updates/chunks, foreground-state transitions, usage, the
//! `replay_complete` marker that closes a `session/resume` replay, session
//! metadata changes, and child sessions (`update_children.rs`).

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::content::{ContentBlock, ContentChunk, MessageId};
use super::extensions::MAINFRAME_META_NAMESPACE;
use super::patch;
use super::session::SessionId;
use super::tool_call::{ToolCallContentChunk, ToolCallUpdate};
pub use super::update_background::{
    BackgroundWork, CancelCapabilities, CancelTerminalRequest, CancelToolCallRequest,
    TerminalExitStatus, TerminalOutput, TerminalOutputChunk, TerminalUpdate,
};
pub use super::update_children::{SessionMessage, SubagentUpdate, UnknownStateUpdate};

/// A user/agent message or agent-thought upsert (schema `AgentMessage` /
/// `AgentThought` / `UserMessage` — structurally identical). `content` is a
/// patch field: omitted leaves the accumulated content unchanged, `null`
/// clears it, and a value replaces it wholesale (chunks, not this variant,
/// are what append).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageUpsert {
    pub message_id: MessageId,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub content: Option<Option<Vec<ContentBlock>>>,
    #[serde(
        default,
        skip_serializing_if = "patch::is_absent",
        with = "patch",
        rename = "_meta"
    )]
    pub meta: Option<Option<Value>>,
}

/// The stop reasons the daemon reports on `idle`. The v2 schema's `stopReason`
/// is an open string; `error` is its failure reason (`ErrorStopReason`).
/// `_mainframe.dev/error`, the name before v2 had one, still reads as `Error`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StopReason {
    EndTurn,
    MaxTokens,
    MaxTurnRequests,
    Refusal,
    Cancelled,
    #[serde(alias = "_mainframe.dev/error")]
    Error,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdleStateUpdate {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stop_reason: Option<StopReason>,
    /// `None` reports nothing about background work; `Some(vec![])` says none runs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<Vec<BackgroundWork>>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

/// `state_update` `running`. Carries an optional `_meta`; when the daemon knows
/// when the current turn began it is
/// `{ "_mainframe.dev": { "startedAtMs": <epoch ms> } }`, identical on every
/// connection and every emission of that turn (live frame and resume replay).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct RunningStateUpdate {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<Vec<BackgroundWork>>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

impl RunningStateUpdate {
    /// A running update stamped with the turn's start; `None` omits `_meta`
    /// entirely rather than inventing a value.
    pub fn started_at(started_at_ms: Option<i64>) -> Self {
        let meta = started_at_ms
            .map(|ms| serde_json::json!({ MAINFRAME_META_NAMESPACE: { "startedAtMs": ms } }));
        Self {
            background: None,
            meta,
        }
    }

    /// The `startedAtMs` this update carries, if any.
    pub fn started_at_ms(&self) -> Option<i64> {
        self.meta
            .as_ref()?
            .get(MAINFRAME_META_NAMESPACE)?
            .get("startedAtMs")?
            .as_i64()
    }
}

/// Foreground-work state transition (schema `StateUpdate`). `RequiresAction`
/// carries the same turn-start `_meta` as `Running`, so a client keeps one
/// elapsed timer while the turn waits on the user.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum SessionState {
    Running(RunningStateUpdate),
    Idle(IdleStateUpdate),
    RequiresAction(RunningStateUpdate),
    Unknown(UnknownStateUpdate),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cost {
    pub amount: f64,
    pub currency: String,
}

/// Context-window occupancy plus cumulative cost (ACP-EVALUATION.md "What to
/// borrow" #5) — one event for both, replacing Mainframe's ad hoc
/// `chat.contextUsage`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageUpdate {
    pub used: u64,
    pub size: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost: Option<Cost>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "sessionUpdate", rename_all = "snake_case")]
pub enum SessionUpdate {
    UserMessageChunk(ContentChunk),
    UserMessage(MessageUpsert),
    AgentMessageChunk(ContentChunk),
    AgentMessage(MessageUpsert),
    AgentThoughtChunk(ContentChunk),
    AgentThought(MessageUpsert),
    StateUpdate(SessionState),
    ToolCallContentChunk(ToolCallContentChunk),
    ToolCallUpdate(ToolCallUpdate),
    UsageUpdate(UsageUpdate),
    ReplayComplete(ReplayComplete),
    SessionInfoUpdate(SessionInfoUpdate),
    SubagentUpdate(SubagentUpdate),
    SessionMessage(SessionMessage),
    SessionMessageChunk(ContentChunk),
    TerminalUpdate(TerminalUpdate),
    TerminalOutputChunk(TerminalOutputChunk),
}

/// Session metadata that changed (schema `SessionInfoUpdate`): an omitted
/// field is unchanged and `null` clears it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfoUpdate {
    #[serde(
        default,
        deserialize_with = "crate::serde_util::double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub title: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "crate::serde_util::double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub updated_at: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

/// Ends the replay of one `session/resume` that asked for history: sent
/// exactly once, after the last replayed update and before current state.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ReplayComplete {
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSessionNotification {
    pub session_id: SessionId,
    pub update: SessionUpdate,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}
