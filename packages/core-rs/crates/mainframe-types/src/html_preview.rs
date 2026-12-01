//! Inline HTML previews an agent publishes with the `mainframe` MCP server's
//! `html_render` tool (todo #437). The daemon stores each preview once, tied
//! to the chat whose credential published it and to the provider's id for the
//! publishing tool call, and the tool returns a small [`HtmlPreviewRef`] as
//! its result. Clients read the reference from that tool result only and
//! fetch the document through the authenticated chat API
//! (`GET /api/chats/{chatId}/html-previews/{previewId}?toolCallId=…`), naming
//! the call whose row shows it. A client that does not know the tool keeps
//! showing the ordinary tool row.

use serde::{Deserialize, Serialize};

/// Largest HTML document one preview may hold, in UTF-8 bytes.
pub const MAX_HTML_PREVIEW_BYTES: usize = 256 * 1024;

/// Most HTML bytes one chat may hold across all its previews.
pub const MAX_HTML_PREVIEW_BYTES_PER_CHAT: usize = 4 * 1024 * 1024;

/// Longest preview title, in characters.
pub const MAX_HTML_PREVIEW_TITLE_CHARS: usize = 120;

/// Longest provider tool-call id a preview is bound to.
pub const MAX_TOOL_CALL_ID_CHARS: usize = 128;

/// Whether `id` can be a provider's tool-call id: Claude's `toolu_…` and
/// Codex's `call_…` are both plain identifiers.
#[must_use]
pub fn is_tool_call_id(id: &str) -> bool {
    id.len() <= MAX_TOOL_CALL_ID_CHARS && crate::ids::is_safe_identifier(id)
}

/// What `html_render` returns, and the only thing a transcript keeps.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HtmlPreviewRef {
    pub preview_id: String,
    pub title: Option<String>,
    pub bytes: usize,
}

/// One stored preview, as the chat API returns it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HtmlPreview {
    pub id: String,
    pub chat_id: String,
    /// The provider's id for the `html_render` call that published it.
    pub tool_call_id: String,
    pub title: Option<String>,
    pub html: String,
    pub bytes: usize,
    pub created_at: String,
}

impl HtmlPreview {
    #[must_use]
    pub fn reference(&self) -> HtmlPreviewRef {
        HtmlPreviewRef {
            preview_id: self.id.clone(),
            title: self.title.clone(),
            bytes: self.bytes,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reference_serializes_in_camel_case() {
        let preview = HtmlPreview {
            id: "hp_1".into(),
            chat_id: "c".into(),
            tool_call_id: "toolu_1".into(),
            title: Some("Chart".into()),
            html: "<p>x</p>".into(),
            bytes: 8,
            created_at: "2026-12-01T00:00:00.000Z".into(),
        };
        assert_eq!(
            serde_json::to_value(preview.reference()).unwrap(),
            serde_json::json!({ "previewId": "hp_1", "title": "Chart", "bytes": 8 })
        );
    }

    #[test]
    fn tool_call_ids_are_bounded_plain_identifiers() {
        assert!(is_tool_call_id("toolu_01AbC"));
        assert!(is_tool_call_id("call_x-1"));
        assert!(is_tool_call_id(&"a".repeat(MAX_TOOL_CALL_ID_CHARS)));
        assert!(!is_tool_call_id(&"a".repeat(MAX_TOOL_CALL_ID_CHARS + 1)));
        assert!(!is_tool_call_id(""));
        assert!(!is_tool_call_id("../x"));
    }
}
