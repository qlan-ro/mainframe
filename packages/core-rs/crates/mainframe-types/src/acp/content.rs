//! ACP content blocks (schema `ContentBlock`) and streamed chunks
//! (`ContentChunk`), scoped to the variants Mainframe produces: `text`,
//! `image` and a prompt's `resource_link` (`LeafContent::Text`, `Image` and
//! `ResourceLink`). `audio` and `resource` have no producer. Adding a variant
//! is additive to this enum.

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub type MessageId = String;

/// `_meta` mirrors the schema's discipline of reserving it on essentially
/// every nested struct; Mainframe uses it for the namespaced truncation
/// marker on tool-result text (`extensions::TruncationMarker`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ContentBlock {
    Text {
        text: String,
        #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
        meta: Option<Value>,
    },
    #[serde(rename_all = "camelCase")]
    Image {
        /// Base64-encoded media payload (schema `ImageContent.data`), shared
        /// with the display and transcript copies of the same image.
        data: crate::shared_str::SharedStr,
        mime_type: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        uri: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
        meta: Option<Value>,
    },
    #[serde(rename_all = "camelCase")]
    ResourceLink {
        uri: String,
        name: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        description: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mime_type: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        size: Option<u64>,
        #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
        meta: Option<Value>,
    },
}

/// One streamed item of message content (schema `ContentChunk`) — the
/// `user_message_chunk` / `agent_message_chunk` / `agent_thought_chunk`
/// `session/update` payload.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentChunk {
    pub message_id: MessageId,
    pub content: ContentBlock,
    #[serde(default, skip_serializing_if = "Option::is_none", rename = "_meta")]
    pub meta: Option<Value>,
}
