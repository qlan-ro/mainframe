use std::{net::SocketAddr, sync::Arc};

use axum::extract::{
    ConnectInfo, DefaultBodyLimit, Path, Request, State, rejection::JsonRejection,
};
use axum::http::{StatusCode, header};
use axum::middleware::{Next, from_fn};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::{Json, Router};
use mainframe_db::artifact_drafts::{self as drafts, Draft, Save};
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
        .call(move |db| drafts::create(db, &project, &request.title, &request.entrypoint, files))
        .await?)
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
        Save::Saved(draft) => document(draft).await,
        Save::TooLarge => Err(input::too_large()),
        Save::Stale => Ok((StatusCode::CONFLICT, Json(json!({
            "success": false,
            "code": "stale_draft_revision",
            "error": "This draft changed. Compare your edits with the latest revision before saving."
        }))).into_response()),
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
        .layer(from_fn(authorize))
}
