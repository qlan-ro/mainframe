//! The whole conversation of a chat about to move, read on its own worker,
//! so the client never has to load the earlier messages first.

use super::bot_exchanges::{self, Copied, Exchange, weave};
use super::*;
use crate::routes::branch_sources::{Row, project_rows};
use axum::extract::Path;
use mainframe_types::chat::ChatMessage;
use mainframe_types::moved_state::MovedState;
use mainframe_types::private_fork::{ForkRole, ForkRow, MAX_FORK_BODY_BYTES, MAX_FORK_ROWS};

const MAX_TITLE_CHARS: usize = 200;
const MOVE_SUGGESTION: &str = "chat_move_propose";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Conversation {
    pub(super) title: String,
    pub(super) adapter_id: String,
    pub(super) updated_at: String,
    pub(super) rows: Vec<ForkRow>,
    /// Only for the owner's own workers.
    state: MovedState,
    #[serde(skip)]
    pub(super) losses: Vec<bot_exchanges::Loss>,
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
        .map_err(|_| ApiError::Unavailable("Couldn’t read this session. Try again.".into()))?;
    let exchanges = bot_exchanges::read(ctx, id).await?;
    // Loading history can update the chat, so its stamp is read afterwards.
    let chat = manager.get_chat(id).ok_or_else(ApiError::chat_not_found)?;
    let title = chat.title.as_deref().map(str::trim).unwrap_or_default();
    let title = if title.is_empty() { "Session" } else { title };
    let (rows, copied) = completed(&messages, &exchanges)?;
    let mut state = state::read(ctx, id, &messages, &copied).await?;
    let session = manager.get_session_for_chat(id);
    let turned_down = session.is_some_and(|session| session.auto_turned_down());
    state::as_it_runs(&mut state.settings, turned_down);
    Ok(Conversation {
        title: title.chars().take(MAX_TITLE_CHARS).collect(),
        adapter_id: chat.adapter_id,
        updated_at: chat.updated_at,
        state,
        losses: super::attachments::losses(&messages, &exchanges),
        rows,
    })
}

/// The move answers it, so its "Nothing has moved" is no longer true.
fn is_move_suggestion(row: &Row) -> bool {
    let tool = row.text.split_whitespace().next();
    row.role == ForkRole::Tool && tool.is_some_and(|name| name.ends_with(MOVE_SUGGESTION))
}

/// Every row, or why the conversation cannot move as it is. Never a part of it.
fn completed(
    messages: &[ChatMessage],
    exchanges: &[Exchange],
) -> Result<(Vec<ForkRow>, Vec<Copied>), ApiError> {
    let projection = project_rows(messages, false);
    let last = projection.rows.last();
    if last.is_none() && exchanges.is_empty() {
        return Err(conflict("Send a message before moving this session."));
    }
    // A turn may end on a tool with nothing left to say.
    let finished = last.is_none_or(|row| row.complete || row.role == ForkRole::Tool);
    if projection.stopped || !finished {
        return Err(conflict(
            "The last reply didn’t finish. Send a follow-up and get a complete reply before moving this session.",
        ));
    }
    let mut kept = projection.rows;
    kept.retain(|row| !is_move_suggestion(row));
    let (rows, copied) = weave(kept, messages, exchanges);
    let bytes = serde_json::to_vec(&rows)
        .map_err(|_| conflict("Couldn’t read this session."))?
        .len();
    if rows.len() > MAX_FORK_ROWS || bytes > MAX_FORK_BODY_BYTES {
        return Err(conflict(&format!(
            "This session is too long to move. A move carries at most {MAX_FORK_ROWS} messages and {} MB of text. Start a new session on the other worker instead.",
            MAX_FORK_BODY_BYTES / 1024 / 1024
        )));
    }
    Ok((rows, copied))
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
        completed(messages, &[]).err().unwrap().to_string()
    }

    #[test]
    fn the_suggestion_a_move_answers_stays_behind() {
        let used = |id: &str, name: &str| json!({"type":"tool_use","id":id,"name":name,"input":{}});
        let told = |id: &str| json!({"type":"tool_result","toolUseId":id,"content":"Nothing has moved.","isError":false});
        let suggestion = "mcp__mainframe__chat_move_propose";
        let messages = [
            said("user", "Build the shop"),
            message(
                "assistant",
                json!([used("a", "Bash"), used("b", suggestion)]),
            ),
            message("tool_result", json!([told("a"), told("b")])),
            said("assistant", "I asked to continue on the studio."),
        ];
        let (rows, _) = completed(&messages, &[]).unwrap();
        let texts: Vec<&str> = rows.iter().map(|row| row.text.as_str()).collect();
        assert_eq!(
            texts,
            [
                "Build the shop",
                "Bash\nNothing has moved.",
                "I asked to continue on the studio."
            ]
        );
    }

    #[test]
    fn only_a_complete_conversation_within_the_limits_moves() {
        let tool = json!([{"type":"tool_use","id":"t","name":"Edit","input":{}}]);
        let ended_on_a_tool = [said("user", "Fix it"), message("assistant", tool)];
        assert_eq!(completed(&ended_on_a_tool, &[]).unwrap().0.len(), 2);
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
            completed(&turns(MAX_FORK_ROWS / 2), &[]).unwrap().0.len(),
            MAX_FORK_ROWS
        );
    }
}
