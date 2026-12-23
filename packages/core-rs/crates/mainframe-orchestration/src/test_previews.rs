//! In-memory `PreviewStore` and `DraftCapture` for the tool tests.

use std::sync::{Arc, Mutex};

use mainframe_types::html_preview::HtmlPreview;
use mainframe_types::sync::LockExt as _;

use crate::errors::{PortError, ToolError};
use crate::ports::{
    BoxFuture, CapturedDraft, DraftCapture, DraftCaptureRequest, DraftFileView,
    DraftRevisionRequest, DraftView, PreviewPublish, PreviewStore,
};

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

/// Records every capture and answers with revision 1, or with `reject`.
#[derive(Clone, Default)]
pub struct FakeDrafts {
    pub requests: Arc<Mutex<Vec<DraftCaptureRequest>>>,
    pub reject: Option<String>,
    pub revisions: Arc<Mutex<Vec<DraftRevisionRequest>>>,
    /// The text `read` returns for any file named.
    pub text: String,
}

impl DraftCapture for FakeDrafts {
    fn capture(
        &self,
        request: DraftCaptureRequest,
    ) -> BoxFuture<'_, Result<CapturedDraft, PortError>> {
        Box::pin(async move {
            if let Some(message) = &self.reject {
                return Err(PortError::Public(ToolError::invalid(message.clone())));
            }
            let draft = CapturedDraft {
                id: format!("draft-{}", self.requests.lock_recover().len() + 1),
                title: request.title.trim().to_string(),
                revision: 1,
            };
            self.requests.lock_recover().push(request);
            Ok(draft)
        })
    }

    fn read(
        &self,
        _project_id: String,
        draft_id: String,
        path: Option<String>,
    ) -> BoxFuture<'_, Result<DraftView, PortError>> {
        Box::pin(async move {
            Ok(DraftView {
                draft: CapturedDraft {
                    id: draft_id,
                    title: "Report".into(),
                    revision: 4,
                },
                entrypoint: "index.html".into(),
                files: vec![DraftFileView {
                    path: "index.html".into(),
                    bytes: self.text.len(),
                    text: path.map(|_| self.text.clone()),
                }],
            })
        })
    }

    fn revise(
        &self,
        request: DraftRevisionRequest,
    ) -> BoxFuture<'_, Result<CapturedDraft, PortError>> {
        Box::pin(async move {
            let draft = CapturedDraft {
                id: request.draft_id.clone(),
                title: "Report".into(),
                revision: request.expected_revision + 1,
            };
            self.revisions.lock_recover().push(request);
            Ok(draft)
        })
    }
}
