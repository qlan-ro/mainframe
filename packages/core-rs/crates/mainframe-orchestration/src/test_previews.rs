//! In-memory `PreviewStore` for the tool tests.

use std::sync::{Arc, Mutex};

use mainframe_types::html_preview::HtmlPreview;
use mainframe_types::sync::LockExt as _;

use crate::errors::PortError;
use crate::ports::{BoxFuture, PreviewPublish, PreviewStore};

#[derive(Clone, Default)]
pub struct FakePreviews {
    pub rows: Arc<Mutex<Vec<HtmlPreview>>>,
}

impl FakePreviews {
    pub fn all(&self) -> Vec<HtmlPreview> {
        self.rows.lock_recover().clone()
    }
}

impl PreviewStore for FakePreviews {
    fn publish(
        &self,
        preview: HtmlPreview,
        chat_budget: usize,
    ) -> BoxFuture<'_, Result<PreviewPublish, PortError>> {
        Box::pin(async move {
            let mut rows = self.rows.lock_recover();
            let same_chat = || rows.iter().filter(|row| row.chat_id == preview.chat_id);
            if let Some(existing) = same_chat().find(|row| row.tool_call_id == preview.tool_call_id)
            {
                return Ok(if existing.id == preview.id {
                    PreviewPublish::Existing(existing.clone())
                } else {
                    PreviewPublish::CallTaken
                });
            }
            let used: usize = same_chat().map(|row| row.bytes).sum();
            if used + preview.bytes > chat_budget {
                return Ok(PreviewPublish::OverBudget { used });
            }
            rows.push(preview.clone());
            Ok(PreviewPublish::Stored(preview))
        })
    }
}
