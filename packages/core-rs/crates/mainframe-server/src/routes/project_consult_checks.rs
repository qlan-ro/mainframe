//! What a consult request must satisfy before anything is stored or sent.

use axum::http::StatusCode;
use mainframe_types::file_reference::FileReference;
use mainframe_types::project_bots::ProjectBot;

use super::{ConsultBody, MAX_REQUEST_ID};
use crate::respond::ApiError;
use crate::routes::project_bots::check_text;

pub(super) fn check_message_id(id: Option<&str>) -> Result<(), ApiError> {
    if id.is_some_and(|id| id.is_empty() || id.len() > MAX_REQUEST_ID) {
        return Err(ApiError::BadRequest(
            "A messageId needs 1 to 200 characters".into(),
        ));
    }
    Ok(())
}

pub(super) fn check_consult(body: &ConsultBody, bot: &ProjectBot) -> Result<(), ApiError> {
    let bad = |message: &str| ApiError::new(StatusCode::BAD_REQUEST, message);
    if bot.coordinator {
        return Err(bad("Only a specialist can be consulted"));
    }
    if bot.shared {
        return Err(bad("Choose a private bot for a consult."));
    }
    let id = body.request_id.as_str();
    if id.trim().is_empty() || id.len() > MAX_REQUEST_ID {
        return Err(bad("A consult needs a requestId of 1 to 200 characters"));
    }
    check_message_id(body.message_id.as_deref())?;
    if body.question.trim().is_empty() {
        return Err(bad("A consult needs a question"));
    }
    if let Some(problem) = body
        .file_reference
        .as_ref()
        .and_then(FileReference::problem)
    {
        return Err(bad(problem));
    }
    check_instructions(body.project_instructions.as_deref())?;
    check_text(&body.question, "question")
}

pub(super) fn check_instructions(text: Option<&str>) -> Result<(), ApiError> {
    check_text(text.unwrap_or_default(), "projectInstructions")
}
