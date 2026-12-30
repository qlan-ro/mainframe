//! Where `html_render` stores the pages a chat publishes.

use mainframe_types::BoxFuture;
use mainframe_types::html_preview::HtmlPreview;

use crate::errors::PortError;

/// How storing an `html_render` preview ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PreviewPublish {
    Stored(HtmlPreview),
    /// The chat already holds this preview (a retried call).
    Existing(HtmlPreview),
    /// This tool call already published a different preview.
    CallTaken,
    /// Storing it would take the chat past `chat_budget` bytes.
    OverBudget {
        used: usize,
    },
}

/// Persistence for `html_previews`. Failures are internal, like [`TaskStore`](super::TaskStore).
pub trait PreviewStore: Send + Sync {
    fn publish(
        &self,
        preview: HtmlPreview,
        chat_budget: usize,
    ) -> BoxFuture<'_, Result<PreviewPublish, PortError>>;
}
