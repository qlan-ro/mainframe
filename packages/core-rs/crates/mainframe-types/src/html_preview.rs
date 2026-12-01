//! Inline HTML previews an agent publishes with the `mainframe` MCP server's
//! `html_render` tool (todo #437). The daemon stores each preview once, tied
//! to the chat whose credential published it, and the tool returns a small
//! [`HtmlPreviewRef`] as its result. Clients read the reference from that
//! tool result only and fetch the document through the authenticated chat API
//! (`GET /api/chats/{chatId}/html-previews/{previewId}`). A client that does
//! not know the tool keeps showing the ordinary tool row.

use serde::{Deserialize, Serialize};

/// Largest HTML document one preview may hold, in UTF-8 bytes.
pub const MAX_HTML_PREVIEW_BYTES: usize = 256 * 1024;

/// Most HTML bytes one chat may hold across all its previews.
pub const MAX_HTML_PREVIEW_BYTES_PER_CHAT: usize = 4 * 1024 * 1024;

/// Longest preview title, in characters.
pub const MAX_HTML_PREVIEW_TITLE_CHARS: usize = 120;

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
}
