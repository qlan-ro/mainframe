//! Questions an Unattended chat asks. `POST /api/chats/{id}/questions/{request}/wait`
//! makes one wait for the person, and `POST /api/chats/{id}/decisions/{decision}`
//! sends the agent another answer than the one it went on with.

use std::sync::Arc;

use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission, SendError};
use mainframe_types::content::LeafContent;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok_empty};
use crate::routes::body::parse_body;
use crate::routes::delegated_tasks::run_to_completion;

#[derive(Deserialize)]
struct AnswerRequest {
    answer: String,
}

async fn wait_for_person(
    State(ctx): State<Arc<AppCtx>>,
    Path((id, request)): Path<(String, String)>,
) -> Response {
    if ctx.chat.chat_manager.hold_question(&id, &request) {
        return ok_empty();
    }
    fail(StatusCode::NOT_FOUND, "This question has no clock")
}

async fn change(
    State(ctx): State<Arc<AppCtx>>,
    Path((id, decision)): Path<(String, String)>,
    body: Bytes,
) -> Response {
    let request = parse_body::<AnswerRequest>(&body);
    let Some(answer) = request.filter(|request| !request.answer.trim().is_empty()) else {
        return fail(StatusCode::BAD_REQUEST, "Invalid request body");
    };
    let sent = run_to_completion(async move {
        let chats = &ctx.chat.chat_manager;
        let text = chats.change_decision(&id, &decision, answer.answer.trim())?;
        let submission = PromptSubmission {
            content: vec![LeafContent::Text {
                text: text.clone(),
                parent_tool_use_id: None,
            }],
            text,
            attachment_ids: None,
            invocation: None,
            route: PromptRoute::Steer,
            message_id: None,
            turn_context: None,
            read_only: false,
        };
        let sent = chats.submit_prompt(&id, submission).await;
        if sent.is_ok() {
            chats.drop_decision(&id, &decision);
        }
        Some(sent)
    })
    .await;
    match sent {
        Ok(Some(Ok(_))) => ok_empty(),
        // The start reported its own failure; this error only names the chat.
        Ok(Some(Err(SendError::NotRunning(_)))) => {
            fail(StatusCode::CONFLICT, "The agent didn’t start.")
        }
        Ok(Some(Err(error))) => fail(StatusCode::CONFLICT, error.to_string()),
        Ok(None) => fail(StatusCode::NOT_FOUND, "This decision is no longer listed"),
        Err(error) => fail(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route(
            "/api/chats/{id}/questions/{request}/wait",
            post(wait_for_person),
        )
        .route("/api/chats/{id}/decisions/{decision}", post(change))
}

#[cfg(test)]
#[path = "chat_unattended_tests.rs"]
mod tests;
