//! `DraftCapture` over the artifact-draft route's own capture, so an agent's
//! draft passes the same path, size and scope checks as a person's.

use mainframe_orchestration::errors::{PortError, ToolError};
use mainframe_orchestration::ports::{BoxFuture, CapturedDraft, DraftCapture, DraftCaptureRequest};

use crate::db::Db;
use crate::respond::ApiError;
use crate::routes::artifact_drafts::{Capture, capture};

pub struct DbDraftCapture {
    db: Db,
}

impl DbDraftCapture {
    pub fn new(db: Db) -> Self {
        Self { db }
    }
}

fn port_error(error: ApiError) -> PortError {
    if error.status().is_client_error() {
        PortError::Public(ToolError::invalid(error.to_string()))
    } else {
        PortError::Internal(format!("artifact draft capture: {error}"))
    }
}

impl DraftCapture for DbDraftCapture {
    fn capture(
        &self,
        request: DraftCaptureRequest,
    ) -> BoxFuture<'_, Result<CapturedDraft, PortError>> {
        Box::pin(async move {
            let draft = capture(
                &self.db,
                request.project_id,
                Capture {
                    title: request.title,
                    entrypoint: request.entrypoint,
                    chat_id: Some(request.chat_id),
                    paths: request.paths,
                },
            )
            .await
            .map_err(port_error)?;
            Ok(CapturedDraft {
                id: draft.summary.id,
                title: draft.summary.title,
                revision: draft.summary.revision,
            })
        })
    }
}
