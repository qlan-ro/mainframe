use std::{net::SocketAddr, sync::Arc};

use axum::extract::{
    ConnectInfo, DefaultBodyLimit, Path, Request, State, rejection::JsonRejection,
};
use axum::http::{StatusCode, header};
use axum::middleware::{Next, from_fn};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use mainframe_db::artifact_drafts::{self as drafts, Draft, Publish, Save};
use mainframe_runtime::auth::TokenPayload;
use mainframe_types::base64_data;
use serde::Serialize;
use serde_json::json;

use crate::ctx::{AppCtx, resolve_scope};
use crate::db::Db;
use crate::net::is_loopback_request;
use crate::respond::{ApiError, fail, ok};

mod input;

pub(crate) use input::Capture;

async fn authorize(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    if !is_loopback_request(peer, request.headers())
        && request.extensions().get::<TokenPayload>().is_none()
    {
        return fail(StatusCode::UNAUTHORIZED, "Unauthorized");
    }
    let mut response = next.run(request).await;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("no-store"),
    );
    response
}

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
    let expected = request.expected_revision;
    let files = tokio::task::spawn_blocking(move || request.replacements())
        .await
        .map_err(|error| ApiError::internal("decode draft edit", error))??;
    let saved = ctx
        .core
        .db
        .call(move |db| drafts::edit(db, &project, &id, expected, files))
        .await?;
    match saved {
        Save::Saved(draft) => document(*draft).await,
        Save::TooLarge => Err(input::too_large()),
        Save::Stale => Ok(stale()),
    }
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
        .layer(from_fn(authorize))
}
