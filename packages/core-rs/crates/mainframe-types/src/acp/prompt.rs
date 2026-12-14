//! `session/prompt` and `$/cancel_request` payloads (pinned v2 schema
//! `6cfd016aa671`). `prompt` stays raw JSON: the dispatcher classifies each
//! block itself so an unsupported or unknown type gets a precise `-32602`
//! instead of a generic decode failure.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::content::MessageId;
use super::jsonrpc::{ErrorCode, RequestId};
use super::session::SessionId;

/// The longest `idempotencyKey` the schema allows, in characters.
pub const IDEMPOTENCY_KEY_MAX_CHARS: usize = 255;

/// A prompt the daemon or its provider refused before inserting it. Outside
/// the JSON-RPC and ACP reserved ranges; `data["_mainframe.dev"]` carries the
/// `PromptFailure`. Generic clients treat it as a failure and show `message`.
pub const PROMPT_REFUSED: ErrorCode = -31001;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptRequest {
    pub session_id: SessionId,
    pub prompt: Vec<Value>,
    /// Omitted and `null` both mean no key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub idempotency_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

/// Sent only once the user message is inserted; `message_id` is the id its
/// `user_message` update carries.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptResponse {
    pub message_id: MessageId,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}

/// `$/cancel_request` params: the id of a request the sender issued.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CancelRequestNotification {
    pub request_id: RequestId,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}
