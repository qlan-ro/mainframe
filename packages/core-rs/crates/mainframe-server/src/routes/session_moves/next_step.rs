//! Sends a moved chat's next step as its first message, at most once.

use super::*;
use mainframe_chat::chat_manager::{PromptRoute, PromptSubmission, SendError};
use mainframe_db::continuations;
use mainframe_types::content::LeafContent;
use mainframe_types::session_move::NextStepOutcome;

/// Sends the step still waiting for `move_id`, or returns `None` when there is
/// none. The claim comes first, so neither a retry nor a crash sends it twice.
pub(super) async fn deliver(
    ctx: Arc<AppCtx>,
    project: String,
    move_id: String,
    chat_id: String,
) -> Result<Option<NextStepOutcome>, ApiError> {
    let db = ctx.core.db.clone();
    let (p, id) = (project.clone(), move_id.clone());
    let claimed = db
        .call(move |db| continuations::claim_next_step(db.connection(), &p, &id))
        .await?;
    let Some(step) = claimed else {
        return Ok(None);
    };
    let Err(error) = send(&ctx, &chat_id, &move_id, &step).await else {
        return Ok(Some(NextStepOutcome::Sent));
    };
    tracing::warn!(chat_id, error = %error, "next step of a move not sent");
    if error.never_delivered() {
        db.call(move |db| {
            continuations::restore_next_step(db.connection(), &project, &move_id, &step)
        })
        .await?;
    }
    Ok(Some(NextStepOutcome::Failed {
        error: error.to_string(),
    }))
}

async fn send(ctx: &AppCtx, chat_id: &str, move_id: &str, step: &str) -> Result<(), SendError> {
    let key = format!("move:{move_id}");
    let submission = PromptSubmission {
        text: step.to_owned(),
        content: vec![LeafContent::Text {
            text: step.to_owned(),
            parent_tool_use_id: None,
        }],
        attachment_ids: None,
        invocation: None,
        route: PromptRoute::Hold,
        message_id: Some(crate::acp_ws::keyed_message_id(chat_id, &key)),
        turn_context: None,
        read_only: false,
    };
    ctx.chat
        .chat_manager
        .submit_prompt(chat_id, submission)
        .await
        .map(|_| ())
}
