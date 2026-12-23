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

/// What `artifact_update` asks to write, scoped to the caller's own project.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DraftRevisionRequest {
    pub project_id: String,
    pub chat_id: String,
    pub draft_id: String,
    pub expected_revision: i64,
    pub paths: Vec<String>,
    /// `(path, text)` for files the model wrote in the call itself.
    pub texts: Vec<(String, String)>,
    pub remove: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DraftView {
    pub draft: CapturedDraft,
    pub entrypoint: String,
    pub files: Vec<DraftFileView>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DraftFileView {
    pub path: String,
    pub bytes: usize,
    /// Only for the requested file, and only when it is UTF-8.
    pub text: Option<String>,
}

/// Reads and writes the private drafts of one project for its agents.
/// A rejected request is [`PortError::Public`], so the model can correct it.
pub trait DraftCapture: Send + Sync {
    fn capture(
        &self,
        request: DraftCaptureRequest,
    ) -> BoxFuture<'_, Result<CapturedDraft, PortError>>;

    /// The draft's files, with the text of `path` when one is named.
    fn read(
        &self,
        project_id: String,
        draft_id: String,
        path: Option<String>,
    ) -> BoxFuture<'_, Result<DraftView, PortError>>;

    /// Writes a new revision, unless the draft changed since `expected_revision`.
    fn revise(
        &self,
        request: DraftRevisionRequest,
    ) -> BoxFuture<'_, Result<CapturedDraft, PortError>>;
}
