//! Private artifact drafts an agent captures from its own chat's files.

use crate::errors::PortError;
use mainframe_types::BoxFuture;

/// What `artifact_create` asks to snapshot. The project and the chat come
/// from the caller's credential, never from the model.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DraftCaptureRequest {
    pub project_id: String,
    pub chat_id: String,
    pub title: String,
    pub entrypoint: String,
    pub paths: Option<Vec<String>>,
}

/// The saved draft, as the tool reports it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CapturedDraft {
    pub id: String,
    pub title: String,
    pub revision: i64,
}

/// Snapshots files from the chat's working directory into a private draft.
/// A rejected request is [`PortError::Public`], so the model can correct it.
pub trait DraftCapture: Send + Sync {
    fn capture(
        &self,
        request: DraftCaptureRequest,
    ) -> BoxFuture<'_, Result<CapturedDraft, PortError>>;
}
