use crate::middleware::private;
use std::sync::Arc;

use axum::extract::{DefaultBodyLimit, Path, State, rejection::JsonRejection};
use axum::http::StatusCode;
use axum::middleware::from_fn;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use mainframe_db::artifact_drafts::{self as drafts, Decision, Draft, Publish, Save};
use mainframe_types::base64_data;
use serde::Serialize;
use serde_json::json;

use crate::ctx::{AppCtx, resolve_scope};
use crate::db::Db;
use crate::respond::{ApiError, ok, ok_empty};

mod agent;
mod input;

pub(crate) use agent::{AgentRevision, revise};
pub(crate) use input::{Capture, File, decode};

fn invalid(error: JsonRejection) -> ApiError {
    if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
        return input::too_large();
    }
    ApiError::BadRequest("Invalid draft request".into())
}

#[derive(Serialize)]
struct Document {
    #[serde(flatten)]
    summary: drafts::Summary,
    files: Vec<input::File>,
}

async fn document(draft: Draft) -> Result<Response, ApiError> {
    tokio::task::spawn_blocking(move || {
        let files = draft
            .files
            .into_iter()
            .map(|file| input::File {
                path: file.path,
                content_base64: base64_data::encode(&file.content),
            })
            .collect::<Vec<_>>();
        ok(Document {
            summary: draft.summary,
            files,
        })
    })
    .await
    .map_err(|error| ApiError::internal("encode artifact draft", error))
}

async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
) -> Result<Response, ApiError> {
    let rows = ctx
        .core
        .db
        .call(move |db| drafts::list(db, &project))
        .await?;
    Ok(ok(rows))
}

async fn read(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    let draft = ctx
        .core
        .db
        .call(move |db| drafts::get(db, &project, &id))
        .await?;
    document(draft).await
}

/// Snapshots files from the chat's directory, or the project root, into a new draft.
pub(crate) async fn capture(
    db: &Db,
    project: String,
    mut request: Capture,
) -> Result<Draft, ApiError> {
    let paths = request.validate()?;
    let base = resolve_scope(db, &project, request.chat_id.as_deref())
        .await?
        .path;
    let files = input::capture(&base, paths).await?;
    Ok(db
        .call(move |db| {
            drafts::create(
                db,
                &project,
                &request.title,
                &request.entrypoint,
                files,
                None,
            )
        })
        .await?)
}

fn conflict(code: &str, error: &str) -> Response {
    let body = json!({"success": false, "code": code, "error": error});
    (StatusCode::CONFLICT, Json(body)).into_response()
}

fn stale() -> Response {
    conflict(
        "stale_draft_revision",
        "This draft changed. Compare your edits with the latest revision before saving.",
    )
}

/// Starts a separate private draft from a published version the caller already holds.
async fn import(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: Result<Json<input::Import>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(mut request) = body.map_err(invalid)?;
    let files = tokio::task::spawn_blocking(move || request.bundle().map(|files| (request, files)))
        .await
        .map_err(|error| ApiError::internal("decode draft import", error))?;
    let (request, files) = files?;
    let draft = ctx
        .core
        .db
        .call(move |db| {
            drafts::create(
                db,
                &project,
                &request.title,
                &request.entrypoint,
                files,
                Some(&request.base),
            )
        })
        .await?;
    document(draft).await
}

async fn published(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: Result<Json<input::Published>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(request) = body.map_err(invalid)?;
    input::validate_base(&request.base)?;
    let marked = ctx
        .core
        .db
        .call(move |db| {
            drafts::mark_published(db, &project, &id, request.expected_revision, &request.base)
        })
        .await?;
    match marked {
        Publish::Marked(draft) => document(*draft).await,
        Publish::Stale => Ok(stale()),
        Publish::Retarget => Ok(conflict(
            "artifact_draft_base_conflict",
            "This draft continues a different published artifact or a newer version.",
        )),
    }
}

async fn create(
    State(ctx): State<Arc<AppCtx>>,
    Path(project): Path<String>,
    body: Result<Json<Capture>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(request) = body.map_err(invalid)?;
    document(capture(&ctx.core.db, project, request).await?).await
}

async fn edit(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: Result<Json<input::Edit>, JsonRejection>,
) -> Result<Response, ApiError> {
    let Json(request) = body.map_err(invalid)?;
    let change = tokio::task::spawn_blocking(move || request.change())
        .await
        .map_err(|error| ApiError::internal("decode draft edit", error))??;
    let saved =
        ctx.core
            .db
            .call(move |db| match change {
                input::Change::Rename(title) => drafts::rename(db, &project, &id, &title)
                    .map(|draft| Save::Saved(Box::new(draft))),
                input::Change::Files { expected, files } => {
                    drafts::edit(db, &project, &id, expected, files)
                }
            })
            .await?;
    match saved {
        Save::Saved(draft) => document(*draft).await,
        Save::TooLarge => Err(input::too_large()),
        Save::Stale => Ok(stale()),
    }
}

async fn remove(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    ctx.core
        .db
        .call(move |db| drafts::delete(db, &project, &id))
        .await?;
    Ok(ok_empty())
}

async fn decided(outcome: Decision) -> Result<Response, ApiError> {
    match outcome {
        Decision::Done(draft) => document(*draft).await,
        Decision::Stale => Ok(stale()),
        Decision::NothingToUndo => Ok(conflict(
            "no_agent_change",
            "There is no agent change to undo.",
        )),
    }
}

async fn undo(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: Result<Json<input::Decide>, JsonRejection>,
) -> Result<Response, ApiError> {
    let expected = body.map_err(invalid)?.0.expected_revision;
    let outcome = ctx
        .core
        .db
        .call(move |db| drafts::undo_agent_change(db, &project, &id, expected))
        .await?;
    decided(outcome).await
}

async fn keep(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, id)): Path<(String, String)>,
    body: Result<Json<input::Decide>, JsonRejection>,
) -> Result<Response, ApiError> {
    let expected = body.map_err(invalid)?.0.expected_revision;
    let outcome = ctx
        .core
        .db
        .call(move |db| drafts::keep_agent_change(db, &project, &id, expected))
        .await?;
    decided(outcome).await
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/projects/{id}/artifact-drafts",
            get(list)
                .post(create)
                .layer(DefaultBodyLimit::max(256 * 1024)),
        )
        .route(
            "/api/projects/{id}/artifact-drafts/{draft_id}",
            get(read)
                .patch(edit)
                .delete(remove)
                .layer(DefaultBodyLimit::max(15 * 1024 * 1024)),
        )
        .route(
            "/api/projects/{id}/artifact-drafts/import",
            post(import).layer(DefaultBodyLimit::max(15 * 1024 * 1024)),
        )
        .route(
            "/api/projects/{id}/artifact-drafts/{draft_id}/published",
            post(published).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route(
            "/api/projects/{id}/artifact-drafts/{draft_id}/undo",
            post(undo).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .route(
            "/api/projects/{id}/artifact-drafts/{draft_id}/keep",
            post(keep).layer(DefaultBodyLimit::max(16 * 1024)),
        )
        .layer(from_fn(private))
}
