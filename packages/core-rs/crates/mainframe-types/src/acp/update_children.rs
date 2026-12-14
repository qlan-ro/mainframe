//! Child sessions on `session/update` (ACP v2 subagents): the announcement a
//! parent sends for an agent-owned child (`subagent_update`) and the messages
//! one session sends another (`session_message`, `session_message_chunk`).

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::content::{ContentBlock, MessageId};
use super::patch;
use super::session::SessionId;
use super::update::{BackgroundWork, CancelCapabilities, SessionState};

/// Announces a child on its immediate parent, then patches it (schema
/// `SubagentUpdate`). Every field but `session_id` is a patch: omitted leaves
/// it unchanged and `null` clears it. `capabilities` grants only `cancel`,
/// while a stoppable task backs the child, and `cwd` is set only when it
/// differs from the parent's.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubagentUpdate {
    pub session_id: SessionId,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub title: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub description: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub capabilities: Option<Option<CancelCapabilities>>,
    /// The child's own `state_update`, mirrored without `sessionUpdate`.
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub state: Option<Option<SessionState>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub cwd: Option<Option<String>>,
    #[serde(
        default,
        skip_serializing_if = "patch::is_absent",
        with = "patch",
        rename = "_meta"
    )]
    pub meta: Option<Option<Value>>,
}

/// An upsert of a message between sessions (schema `SessionMessage`), reported
/// in the transcript of the outer session. The participants are patch fields
/// too: an unknown sender is omitted, never assumed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionMessage {
    pub message_id: MessageId,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub sender_session_id: Option<Option<SessionId>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub recipient_session_id: Option<Option<SessionId>>,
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

/// `state_update` `unknown`: the agent can no longer observe the session's
/// foreground work. Not an outcome; a later state replaces it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct UnknownStateUpdate {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background: Option<Vec<BackgroundWork>>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

#[cfg(test)]
#[path = "update_children_tests.rs"]
mod tests;
