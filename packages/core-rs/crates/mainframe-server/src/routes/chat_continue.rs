//! A chat that a usage limit or a restart stopped: `POST /api/chats/{id}/continue`
//! sends it on, with another provider when the body names one, and
//! `POST /api/chats/{id}/wait-for-me` decides whether it goes on by itself.

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use mainframe_chat::chat_manager::ContinueWithError;
use mainframe_types::segment::SwitchProviderRequest;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok_empty, status_of};
use crate::routes::body::parse_body;
use crate::routes::delegated_tasks::run_to_completion;

#[derive(Deserialize)]
struct WaitRequest {
    wait: bool,
}

fn refused(action: &str, status: StatusCode, message: String) -> Response {
    if status == StatusCode::INTERNAL_SERVER_ERROR {
        return crate::respond::fail_internal(action.to_owned(), &message, message.clone());
    }
    fail(status, message)
}

async fn go_on(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, body: Bytes) -> Response {
    if !mainframe_types::ids::is_safe_identifier(&id) {
        return fail(StatusCode::BAD_REQUEST, "Invalid chat id");
    }
    let with = if body.is_empty() {
        None
    } else {
        match parse_body::<SwitchProviderRequest>(&body) {
            Some(request) if mainframe_types::ids::is_safe_identifier(&request.adapter_id) => {
                Some(request)
            }
            _ => return fail(StatusCode::BAD_REQUEST, "Invalid request body"),
        }
    };
    let done = run_to_completion(async move {
        let chats = &ctx.chat.chat_manager;
        match with {
            Some(request) => chats.continue_stopped_with(&id, &request).await,
            None => chats.continue_stopped(&id, false).await.map_err(Into::into),
        }
    })
    .await;
    match done {
        Ok(Ok(())) => ok_empty(),
        Ok(Err(error)) => {
            let status = match &error {
                ContinueWithError::Switch(error) => status_of(error),
                // The chat says why itself.
                ContinueWithError::Send(_) => StatusCode::CONFLICT,
            };
            refused("continue a stopped chat", status, error.to_string())
        }
        Err(error) => refused(
            "continue a stopped chat",
            StatusCode::INTERNAL_SERVER_ERROR,
            error.to_string(),
        ),
    }
}

async fn wait_for_me(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    if !mainframe_types::ids::is_safe_identifier(&id) {
        return fail(StatusCode::BAD_REQUEST, "Invalid chat id");
    }
    let Some(request) = parse_body::<WaitRequest>(&body) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    ctx.chat.chat_manager.wait_for_person(&id, request.wait);
    ok_empty()
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/chats/{id}/continue", post(go_on))
        .route("/api/chats/{id}/wait-for-me", post(wait_for_me))
}

#[cfg(test)]
#[path = "chat_continue_tests.rs"]
mod tests;
