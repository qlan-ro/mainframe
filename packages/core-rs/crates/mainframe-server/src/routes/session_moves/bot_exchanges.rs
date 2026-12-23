//! What the member asked this project's bots from a chat about to move. The
//! answers live in chats of their own, which stay here, so the moved
//! conversation takes each exchange as text that names the bot.

use super::*;
use crate::routes::branch_sources::{Projection, Row, project_rows};
use mainframe_db::AskedConsult;
use mainframe_types::chat::ChatMessage;
use mainframe_types::private_fork::ForkRole;

pub(super) struct Exchange {
    asked: AskedConsult,
    answer: Result<String, Missing>,
}

/// Why an answer stays behind.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Missing {
    Unfinished,
    Unavailable,
}

/// An answer the move can't carry, for the review.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Loss {
    kind: &'static str,
    bot: String,
    question: String,
    reason: Missing,
}

/// The exchanges of `chat`, oldest first.
pub(super) async fn read(ctx: &AppCtx, chat: &str) -> Result<Vec<Exchange>, ApiError> {
    let home = chat.to_owned();
    let db = &ctx.core.db;
    let asked = db.call(move |db| db.project_bots.asked_from(&home)).await?;
    let mut exchanges = Vec::with_capacity(asked.len());
    for asked in asked {
        let answer = answer(ctx, asked.chat_id.as_deref()).await;
        exchanges.push(Exchange { asked, answer });
    }
    Ok(exchanges)
}

async fn answer(ctx: &AppCtx, chat: Option<&str>) -> Result<String, Missing> {
    let chat = chat.ok_or(Missing::Unavailable)?;
    let manager = &ctx.chat.chat_manager;
    let messages = manager
        .try_get_messages(chat, false)
        .await
        .map_err(|_| Missing::Unavailable)?;
    first_answer(&project_rows(&messages, manager.is_chat_working(chat)))
}

/// The reply to the question itself. What the member and the bot said after it
/// was never part of the chat that moves.
fn first_answer(projection: &Projection) -> Result<String, Missing> {
    let mut rows = projection.rows.iter();
    rows.next().ok_or(Missing::Unavailable)?;
    let reply: Vec<&Row> = rows.take_while(|row| row.role != ForkRole::User).collect();
    let text: Vec<&str> = reply
        .iter()
        .filter(|row| row.role == ForkRole::Assistant)
        .map(|row| row.text.trim())
        .collect();
    if text.is_empty() || reply.iter().any(|row| !row.complete) {
        return Err(Missing::Unfinished);
    }
    Ok(text.join("\n\n"))
}

pub(super) fn losses(exchanges: &[Exchange]) -> Vec<Loss> {
    let missing = |exchange: &Exchange| {
        Some(Loss {
            kind: "botAnswer",
            bot: exchange.asked.bot.clone(),
            question: exchange.asked.question.clone(),
            reason: *exchange.answer.as_ref().err()?,
        })
    };
    exchanges.iter().filter_map(missing).collect()
}

impl Exchange {
    fn rows(&self) -> [(ForkRole, String); 2] {
        let bot = &self.asked.bot;
        let answer = match &self.answer {
            Ok(text) => format!("{bot} (project bot) answered:\n\n{text}"),
            Err(Missing::Unfinished) => {
                format!("{bot} (project bot) had not finished answering when this chat moved.")
            }
            Err(Missing::Unavailable) => {
                format!(
                    "The answer of {bot} (project bot) was no longer available when this chat moved."
                )
            }
        };
        let question = format!("@{bot} {}", self.asked.question);
        [(ForkRole::User, question), (ForkRole::Assistant, answer)]
    }

    /// The row this exchange goes before: the next prompt after the message it
    /// was asked under, as the transcript shows it.
    fn place(&self, rows: &[Row], messages: &[ChatMessage]) -> usize {
        let Some(anchor) = &self.asked.message_id else {
            return 0;
        };
        let Some(under) = messages.iter().position(|m| &m.id == anchor) else {
            return rows.len();
        };
        rows.iter()
            .position(|row| row.role == ForkRole::User && row.message > under)
            .unwrap_or(rows.len())
    }
}

/// `rows` with every exchange at its place.
pub(super) fn weave(
    rows: Vec<Row>,
    messages: &[ChatMessage],
    exchanges: &[Exchange],
) -> Vec<(ForkRole, String)> {
    let mut placed: Vec<_> = exchanges
        .iter()
        .map(|exchange| (exchange.place(&rows, messages), exchange))
        .collect();
    placed.sort_by_key(|(at, _)| *at);
    let mut placed = placed.into_iter().peekable();
    let mut out = Vec::with_capacity(rows.len() + exchanges.len() * 2);
    for (index, row) in rows.into_iter().enumerate() {
        while let Some((_, exchange)) = placed.next_if(|(at, _)| *at <= index) {
            out.extend(exchange.rows());
        }
        out.push((row.role, row.text));
    }
    out.extend(placed.flat_map(|(_, exchange)| exchange.rows()));
    out
}
