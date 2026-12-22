//! One encoded transcript item, and access to the metadata every kind carries.

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::tool_call::{ToolCallContent, ToolCallStatus, ToolKind};
use serde_json::{Map, Value};

use crate::namespace::{namespace, namespace_mut};

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum ItemRole {
    User,
    Agent,
}

/// One encoded item, addressed by [`EncodedItem::id`]. The diff engine compares
/// two `Vec<EncodedItem>` snapshots by id to decide chunk-append vs.
/// full-revision vs. patch.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub enum EncodedItem {
    Message {
        id: String,
        role: ItemRole,
        content: Vec<ContentBlock>,
        meta: Option<Value>,
    },
    Thought {
        id: String,
        content: Vec<ContentBlock>,
        meta: Option<Value>,
    },
    ToolCall {
        id: String,
        title: String,
        kind: ToolKind,
        status: ToolCallStatus,
        raw_input: Value,
        content: Vec<ToolCallContent>,
        meta: Option<Value>,
    },
}

impl EncodedItem {
    pub fn id(&self) -> &str {
        match self {
            Self::Message { id, .. } | Self::Thought { id, .. } | Self::ToolCall { id, .. } => id,
        }
    }

    /// The item's `_meta["_mainframe.dev"]` object.
    pub(crate) fn namespace(&self) -> Option<&Map<String, Value>> {
        match self {
            Self::Message { meta, .. }
            | Self::Thought { meta, .. }
            | Self::ToolCall { meta, .. } => namespace(meta.as_ref()),
        }
    }

    pub(crate) fn namespace_mut(&mut self) -> Option<&mut Map<String, Value>> {
        match self {
            Self::Message { meta, .. }
            | Self::Thought { meta, .. }
            | Self::ToolCall { meta, .. } => namespace_mut(meta),
        }
    }

    /// The tool call whose sub-agent this item belongs to.
    pub(crate) fn parent(&self) -> Option<&str> {
        self.namespace()?.get("parentToolCallId")?.as_str()
    }

    /// Whether the namespace holds `key: true`.
    pub(crate) fn is_flagged(&self, key: &str) -> bool {
        self.namespace().and_then(|ns| ns.get(key)) == Some(&Value::Bool(true))
    }
}
