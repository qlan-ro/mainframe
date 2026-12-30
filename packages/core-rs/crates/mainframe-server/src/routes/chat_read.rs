//! `POST /api/chats/{id}/read`: the person saw the chat on one of their devices.
//! `unreadAt` is the mark that device showed, so an answer that came since stays unread.

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok_empty};
use crate::routes::body::parse_body;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadRequest {
    unread_at: String,
}

async fn read(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, body: Bytes) -> Response {
    let Some(request) = parse_body::<ReadRequest>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    if ctx.chat.chat_manager.mark_read(&id, &request.unread_at) {
        return ok_empty();
    }
    fail(StatusCode::NOT_FOUND, "Session not found")
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/chats/{id}/read", post(read))
}

#[cfg(test)]
#[path = "chat_read_tests.rs"]
mod tests;
