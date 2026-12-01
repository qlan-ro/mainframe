//! `GET /api/chats/{chatId}/html-previews/{previewId}?toolCallId=…`: the HTML
//! document the `html_render` call `toolCallId` in that chat published (todo
//! #437). The lookup is keyed by all three, so a reference copied into another
//! chat, or shown on another call's row, resolves to nothing. The document is
//! returned as JSON data; the client renders it in its own sandbox and never
//! loads it from the daemon's origin.

use std::sync::Arc;

use axum::Router;
use axum::extract::{Path, Query, State};
use axum::response::Response;
use axum::routing::get;
use mainframe_orchestration::input::check_id;
use mainframe_types::html_preview::is_tool_call_id;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PreviewQuery {
    /// The call whose transcript row asks for the preview.
    tool_call_id: Option<String>,
}

async fn get_preview(
    State(ctx): State<Arc<AppCtx>>,
    Path((chat_id, preview_id)): Path<(String, String)>,
    Query(query): Query<PreviewQuery>,
) -> Result<Response, ApiError> {
    let tool_call_id = query.tool_call_id.unwrap_or_default();
    if check_id("chatId", &chat_id).is_err()
        || check_id("previewId", &preview_id).is_err()
        || !is_tool_call_id(&tool_call_id)
    {
        return Err(ApiError::BadRequest("Invalid id".into()));
    }
    let preview = ctx
        .core
        .db
        .call(move |db| db.html_previews.get(&chat_id, &tool_call_id, &preview_id))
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
