//! The one message that starts a consult or a handoff chat, and what may
//! travel with it.

use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_types::content::LeafContent;
use mainframe_types::turn_context::{ProjectRules, TurnContext};

use crate::ctx::AppCtx;
use crate::respond::ApiError;

const RULES_TOO_LONG: &str =
    "This project's instructions and knowledge are too long to send. Shorten them and try again.";

pub(in super::super) fn check_rules(rules: Option<&ProjectRules>) -> Result<(), ApiError> {
    let too_large = rules.is_some_and(|rules| TurnContext::from(rules.clone()).is_too_large());
    if too_large {
        return Err(ApiError::BadRequest(RULES_TOO_LONG.into()));
    }
    Ok(())
}

/// Sends `prompt` as the chat's message keyed by `key` unless it already went.
/// `turn_context` reaches the provider on that turn only.
pub(in super::super) async fn ask_once(
    ctx: &AppCtx,
    chat_id: &str,
    key: &str,
    prompt: String,
    turn_context: Option<TurnContext>,
) -> Result<(), ApiError> {
    if was_asked(ctx, chat_id, key).await? {
        return Ok(());
    }
    let message_id = crate::acp_ws::keyed_message_id(chat_id, key);
    let submission = PromptSubmission {
        content: vec![LeafContent::Text {
            text: prompt.clone(),
            parent_tool_use_id: None,
        }],
        text: prompt,
        attachment_ids: None,
        invocation: None,
        route: PromptRoute::Hold,
        message_id: Some(message_id),
        turn_context,
    };
    ctx.chat
        .chat_manager
        .submit_prompt(chat_id, submission)
        .await
        .map_err(|e| unavailable(&e))?;
    Ok(())
}

fn unavailable(error: &dyn std::fmt::Display) -> ApiError {
    ApiError::new(
        axum::http::StatusCode::SERVICE_UNAVAILABLE,
        error.to_string(),
    )
}

pub(super) async fn was_asked(ctx: &AppCtx, chat_id: &str, key: &str) -> Result<bool, ApiError> {
    let message_id = crate::acp_ws::keyed_message_id(chat_id, key);
    let status = ctx.chat.chat_manager.prompt_status(chat_id, &message_id);
    Ok(status.await.map_err(|e| unavailable(&e))?.is_some())
}
