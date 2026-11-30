//! What an adapter says about one assistant message it emits.

use serde::{Deserialize, Serialize};

/// Token usage sub-object. Fields are snake_case on the wire (they mirror the
/// CLI's own usage payload) — no camelCase rename.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MessageUsage {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_tokens: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_tokens: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_creation_input_tokens: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cache_read_input_tokens: Option<i64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MessageMetadata {
    #[serde(skip)]
    pub hidden_prompt_event: Option<String>,
    /// The provider turn (one part of a Mainframe turn) this message belongs
    /// to, keyed as history keys it, so live and reloaded transcripts split
    /// at the same places (`turnGroup` metadata).
    #[serde(skip)]
    pub turn_group: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage: Option<MessageUsage>,
    /// The adapter's stable message ID, used internally as the chat message ID.
    /// When absent, the sink mints an ID.
    #[serde(skip)]
    pub vendor_id: Option<String>,
}
