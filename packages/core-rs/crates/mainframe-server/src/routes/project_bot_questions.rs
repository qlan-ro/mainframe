//! The one message that starts a consult or a handoff chat.

use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission};
use mainframe_types::content::LeafContent;
use mainframe_types::turn_context::TurnContext;

use crate::ctx::AppCtx;
use crate::respond::ApiError;

/// Sends `prompt` as the chat's message keyed by `key` unless it already went.
/// `turn_context` reaches the provider on that turn only.
pub(in super::super) async fn ask_once(
    ctx: &AppCtx,
    chat_id: &str,
    key: &str,
    prompt: String,
    turn_context: TurnContext,
) -> Result<(), ApiError> {
    ask_with_files(ctx, chat_id, key, prompt, turn_context, Vec::new()).await
}

/// [`ask_once`], with files already stored for the chat.
pub(super) async fn ask_with_files(
    ctx: &AppCtx,
    chat_id: &str,
    key: &str,
    prompt: String,
    turn_context: TurnContext,
    files: Vec<String>,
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
        attachment_ids: (!files.is_empty()).then_some(files),
        invocation: None,
        route: PromptRoute::Hold,
        message_id: Some(message_id),
        turn_context: Some(turn_context),
        read_only: false,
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
