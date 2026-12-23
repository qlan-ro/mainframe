//! `DraftCapture` over the artifact-draft route's own capture, so an agent's
//! draft passes the same path, size and scope checks as a person's.

use mainframe_db::artifact_drafts as drafts;
use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_orchestration::ports::{
    BoxFuture, CapturedDraft, DraftCapture, DraftCaptureRequest, DraftFileView,
    DraftRevisionRequest, DraftView,
};

use crate::db::Db;
use crate::own_files::OwnFiles;
use crate::respond::ApiError;
use crate::routes::artifact_drafts::{AgentRevision, Capture, capture, revise};

pub struct DbDraftCapture {
    db: Db,
    own_files: OwnFiles,
}

impl DbDraftCapture {
    pub fn new(db: Db, own_files: OwnFiles) -> Self {
        Self { db, own_files }
    }
}

fn port_error(error: ApiError) -> PortError {
    if error.status().is_client_error() {
        PortError::Public(ToolError::invalid(error.to_string()))
    } else {
        PortError::Internal(format!("artifact draft capture: {error}"))
    }
}

fn captured(summary: drafts::Summary) -> CapturedDraft {
    CapturedDraft {
        id: summary.id,
        title: summary.title,
        revision: summary.revision,
    }
}

fn view(draft: drafts::Draft, path: Option<&str>) -> DraftView {
    let files = draft.files.into_iter().map(|file| DraftFileView {
        bytes: file.content.len(),
        text: (path == Some(file.path.as_str()))
            .then(|| String::from_utf8(file.content).ok())
            .flatten(),
        path: file.path,
    });
    DraftView {
        entrypoint: draft.summary.entrypoint.clone(),
        files: files.collect(),
        draft: captured(draft.summary),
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
                &self.own_files,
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
            Ok(captured(draft.summary))
        })
    }

    fn read(
        &self,
        project_id: String,
        draft_id: String,
        path: Option<String>,
    ) -> BoxFuture<'_, Result<DraftView, PortError>> {
        Box::pin(async move {
            let draft = self
                .db
                .call(move |db| {
                    drafts::find(db, &project_id, &draft_id)?.require_agent_access()?;
                    drafts::get(db, &project_id, &draft_id)
                })
                .await
                .map_err(|error| port_error(error.into()))?;
            Ok(view(draft, path.as_deref()))
        })
    }

    fn revise(
        &self,
        request: DraftRevisionRequest,
    ) -> BoxFuture<'_, Result<CapturedDraft, PortError>> {
        Box::pin(async move {
            let revision = AgentRevision {
                chat_id: request.chat_id,
                draft_id: request.draft_id,
                expected_revision: request.expected_revision,
                paths: request.paths,
                texts: request.texts,
                remove: request.remove,
            };
            revise(&self.db, &self.own_files, request.project_id, revision)
                .await
                .map_err(port_error)?
                .map(captured)
                .ok_or_else(|| {
                    PortError::Public(ToolError::new(
                        ErrorCode::StaleDraftRevision,
                        "This draft changed since you read it. Read it again, then redo your change.",
                    ))
                })
        })
    }
}
