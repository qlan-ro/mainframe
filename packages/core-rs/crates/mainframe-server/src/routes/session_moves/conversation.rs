//! The whole conversation of a chat about to move, read on its own worker,
//! so the client never has to load the earlier messages first.

use super::*;
use crate::routes::branch_sources::project_rows;
use axum::extract::Path;
use mainframe_types::chat::ChatMessage;
use mainframe_types::private_fork::{ForkRole, ForkRow, MAX_FORK_BODY_BYTES, MAX_FORK_ROWS};

const MAX_TITLE_CHARS: usize = 200;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Conversation {
    pub(super) title: String,
    pub(super) adapter_id: String,
    pub(super) updated_at: String,
    pub(super) rows: Vec<ForkRow>,
}

pub(super) async fn read(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
) -> Result<Response, ApiError> {
    let _guard = source::lock(&ctx, &id).await?;
    Ok(ok(load(&ctx, &id).await?))
}

/// Needs the chat's move lock, so no reply arrives halfway.
pub(super) async fn load(ctx: &AppCtx, id: &str) -> Result<Conversation, ApiError> {
    let manager = &ctx.chat.chat_manager;
    source::source(ctx, id, None).await?;
    let messages = manager
        .try_get_messages(id, false)
        .await
        .map_err(|_| ApiError::Unavailable("Couldn’t read this conversation. Try again.".into()))?;
    // Loading history can update the chat, so its stamp is read afterwards.
    let chat = manager.get_chat(id).ok_or_else(ApiError::chat_not_found)?;
    let title = chat.title.as_deref().map(str::trim).unwrap_or_default();
    let title = if title.is_empty() { "Session" } else { title };
    Ok(Conversation {
        title: title.chars().take(MAX_TITLE_CHARS).collect(),
        adapter_id: chat.adapter_id,
        updated_at: chat.updated_at,
        rows: completed(&messages)?,
    })
}

/// Every row, or why the conversation cannot move as it is. Never a part of it.
fn completed(messages: &[ChatMessage]) -> Result<Vec<ForkRow>, ApiError> {
    let projection = project_rows(messages, false);
    let Some(last) = projection.rows.last() else {
        return Err(conflict("Send a message before moving this session."));
    };
    // A turn may end on a tool with nothing left to say.
    let finished = last.complete || last.role == ForkRole::Tool;
    if projection.stopped || !finished {
        return Err(conflict(
            "The last reply didn’t finish. Send a follow-up and get a complete reply before moving this session.",
        ));
    }
    let rows: Vec<ForkRow> = projection
        .rows
        .into_iter()
        .map(|row| ForkRow {
            role: row.role,
            text: row.text,
            complete: true,
        })
        .collect();
    let bytes = serde_json::to_vec(&rows)
        .map_err(|_| conflict("Couldn’t read this conversation."))?
        .len();
    if rows.len() > MAX_FORK_ROWS || bytes > MAX_FORK_BODY_BYTES {
        return Err(conflict(&format!(
            "This conversation is too long to move. A move carries at most {MAX_FORK_ROWS} messages and {} MB of text. Start a new session on the other worker instead.",
            MAX_FORK_BODY_BYTES / 1024 / 1024
        )));
    }
    Ok(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn message(role: &str, content: serde_json::Value) -> ChatMessage {
        serde_json::from_value(
            json!({"id":"m","chatId":"c","type":role,"content":content,"timestamp":"now"}),
        )
        .unwrap()
    }

    fn said(role: &str, text: &str) -> ChatMessage {
        message(role, json!([{"type":"text","text":text}]))
    }

    fn refusal(messages: &[ChatMessage]) -> String {
        completed(messages).unwrap_err().to_string()
    }

    #[test]
    fn only_a_complete_conversation_within_the_limits_moves() {
        let tool = json!([{"type":"tool_use","id":"t","name":"Edit","input":{}}]);
        let ended_on_a_tool = [said("user", "Fix it"), message("assistant", tool)];
        assert_eq!(completed(&ended_on_a_tool).unwrap().len(), 2);
        assert!(refusal(&[]).contains("Send a message"));
        assert!(refusal(&[said("user", "Hello")]).contains("didn’t finish"));
        let failed = json!([{"type":"error","message":"overloaded"}]);
        let failed = [
            said("user", "Hi"),
            said("assistant", "So"),
            message("error", failed),
        ];
        assert!(refusal(&failed).contains("didn’t finish"));
        let turn = [said("user", "Hi"), said("assistant", "Hello")];
        let turns = |count: usize| -> Vec<ChatMessage> {
            turn.iter().cycle().take(count * 2).cloned().collect()
        };
        let long = turns(MAX_FORK_ROWS / 2 + 1);
        assert!(refusal(&long).contains("too long to move"));
        let large = [
            said("user", &"x".repeat(MAX_FORK_BODY_BYTES)),
            said("assistant", "Ok"),
        ];
        assert!(refusal(&large).contains("too long to move"));
        assert_eq!(
            completed(&turns(MAX_FORK_ROWS / 2)).unwrap().len(),
            MAX_FORK_ROWS
        );
    }
}
