//! `GET /api/chats/{chatId}/html-previews/{previewId}`: the HTML document an
//! agent in that chat published with `html_render` (todo #437). The lookup is
//! keyed by both ids, so a reference copied into another chat resolves to
//! nothing there. The document is returned as JSON data; the client renders
//! it in its own sandbox and never loads it from the daemon's origin.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, State};
use axum::response::Response;
use axum::routing::get;
use mainframe_orchestration::input::check_id;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

async fn get_preview(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, preview_id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    if check_id("chatId", &chat_id).is_err() || check_id("previewId", &preview_id).is_err() {
        return Err(ApiError::BadRequest("Invalid id".into()));
    }
    let preview = ctx
        .core
        .db
        .call(move |db| db.html_previews.get(&chat_id, &preview_id))
        .await
        .map_err(|err| ApiError::internal("get html preview", &err))?;
    preview
        .map(ok)
        .ok_or_else(|| ApiError::NotFound("Preview not found".into()))
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route(
        "/api/chats/{chatId}/html-previews/{previewId}",
        get(get_preview),
    )
}
