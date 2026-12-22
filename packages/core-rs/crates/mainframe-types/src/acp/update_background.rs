//! Work that runs independently of a session's foreground turn (ACP v2
//! background work): the `background` snapshot a `state_update` carries,
//! agent-owned terminals (`terminal_update`, `terminal_output_chunk`), the
//! controls an item advertises, and the requests that stop one item.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::patch;
use super::session::SessionId;
use super::tool_call::ToolCallId;

/// One item of a `background` snapshot. Each was announced on its own update
/// before any snapshot lists it.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum BackgroundWork {
    Terminal {
        #[serde(rename = "terminalId")]
        terminal_id: String,
    },
    ToolCall {
        #[serde(rename = "toolCallId")]
        tool_call_id: ToolCallId,
    },
    Subagent {
        #[serde(rename = "sessionId")]
        session_id: SessionId,
    },
}

/// The client controls an item permits (schema `ToolCallCapabilities`,
/// `TerminalCapabilities`, `SubagentSessionCapabilities`): `cancel: {}`
/// allows the matching cancel request.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct CancelCapabilities {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cancel: Option<Map<String, Value>>,
}

impl CancelCapabilities {
    pub fn cancellable() -> Self {
        Self {
            cancel: Some(Map::new()),
        }
    }
}

/// An authoritative replacement of a terminal's output: base64 bytes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TerminalOutput {
    pub data: String,
}

/// The process exited. The object's presence alone says so, even when
/// neither an exit code nor a signal is known.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalExitStatus {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signal: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

/// An upsert of an agent-owned terminal (schema `TerminalUpdate`). Every
/// field but `terminal_id` is a patch: omitted leaves it unchanged and `null`
/// clears it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalUpdate {
    pub terminal_id: String,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub command: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub cwd: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub output: Option<Option<TerminalOutput>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub exit_status: Option<Option<TerminalExitStatus>>,
    #[serde(default, skip_serializing_if = "patch::is_absent", with = "patch")]
    pub capabilities: Option<Option<CancelCapabilities>>,
    #[serde(
        default,
        skip_serializing_if = "patch::is_absent",
        with = "patch",
        rename = "_meta"
    )]
    pub meta: Option<Option<Value>>,
}

/// Bytes appended to a terminal's output, base64-encoded on their own.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalOutputChunk {
    pub terminal_id: String,
    pub data: String,
}

/// `tool_call/cancel` params: stop one tool call that advertises `cancel`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelToolCallRequest {
    pub session_id: SessionId,
    pub tool_call_id: ToolCallId,
}

/// `terminal/cancel` params: stop one terminal that advertises `cancel`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelTerminalRequest {
    pub session_id: SessionId,
    pub terminal_id: String,
}

#[cfg(test)]
#[path = "update_background_tests.rs"]
mod tests;
