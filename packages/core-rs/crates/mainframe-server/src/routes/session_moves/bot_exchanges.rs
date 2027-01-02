//! What the member asked this project's bots from a chat about to move. The
//! answers live in chats of their own, which stay here, so the moved
//! conversation takes each exchange as text that names the bot.

use super::*;
use crate::routes::branch_sources::{Projection, Row, project_rows};
use mainframe_db::AskedConsult;
use mainframe_types::chat::ChatMessage;
use mainframe_types::private_fork::{ForkRole, ForkRow};

pub(super) struct Exchange {
    asked: AskedConsult,
    files: Vec<String>,
    answer: Result<Answer, Missing>,
}

struct Answer {
    text: String,
    timestamp: String,
}

/// Why an answer stays behind.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Missing {
    Unfinished,
    Unavailable,
}

/// An answer the move can't carry, for the review.
#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(super) enum Loss {
    BotAnswer {
        bot: String,
        question: String,
        reason: Missing,
    },
    Attachment {
        name: String,
    },
}

/// The exchanges of `chat`, oldest first.
pub(super) async fn read(ctx: &AppCtx, chat: &str) -> Result<Vec<Exchange>, ApiError> {
    let home = chat.to_owned();
    let db = &ctx.core.db;
    let asked = db.call(move |db| db.project_bots.asked_from(&home)).await?;
    let mut exchanges = Vec::with_capacity(asked.len());
    for asked in asked {
        let mut files = Vec::new();
        let answer = answer(ctx, asked.chat_id.as_deref(), &mut files).await;
        exchanges.push(Exchange {
            asked,
            answer,
            files,
        });
    }
    Ok(exchanges)
}

async fn answer(
    ctx: &AppCtx,
    chat: Option<&str>,
    files: &mut Vec<String>,
) -> Result<Answer, Missing> {
    let chat = chat.ok_or(Missing::Unavailable)?;
    let manager = &ctx.chat.chat_manager;
    let messages = manager
        .try_get_messages(chat, false)
        .await
        .map_err(|_| Missing::Unavailable)?;
    let projection = project_rows(&messages, manager.is_chat_working(chat));
    if let Some(first) = projection
        .rows
        .first()
        .filter(|row| row.role == ForkRole::User)
    {
        *files = attachments::names(&messages[first.message]);
    }
    first_answer(&projection, &messages)
}

/// The reply to the question itself. What the member and the bot said after it
/// was never part of the chat that moves.
fn first_answer(projection: &Projection, messages: &[ChatMessage]) -> Result<Answer, Missing> {
    let mut rows = projection.rows.iter();
    rows.next().ok_or(Missing::Unavailable)?;
    let reply: Vec<&Row> = rows.take_while(|row| row.role != ForkRole::User).collect();
    let text: Vec<&str> = reply
        .iter()
        .filter(|row| row.role == ForkRole::Assistant)
        .map(|row| row.text.trim())
        .collect();
    let last = reply.last().filter(|_| !text.is_empty());
    let last = last.ok_or(Missing::Unfinished)?;
    if reply.iter().any(|row| !row.complete || !row.settled) {
        return Err(Missing::Unfinished);
    }
    Ok(Answer {
        text: text.join("\n\n"),
        timestamp: messages[last.message].timestamp.clone(),
    })
}

pub(super) fn losses(exchanges: &[Exchange]) -> Vec<Loss> {
    let missing = |exchange: &Exchange| {
        Some(Loss::BotAnswer {
            bot: exchange.asked.bot.clone(),
            question: exchange.asked.question.clone(),
            reason: *exchange.answer.as_ref().err()?,
        })
    };
    let files = exchanges.iter().flat_map(|exchange| {
        exchange
            .files
            .iter()
            .cloned()
            .map(|name| Loss::Attachment { name })
    });
    exchanges.iter().filter_map(missing).chain(files).collect()
}

impl Exchange {
    fn rows(&self) -> [ForkRow; 2] {
        let bot = &self.asked.bot;
        let answer = match &self.answer {
            Ok(answer) => format!("{bot} (project bot) answered:\n\n{}", answer.text),
            Err(Missing::Unfinished) => {
                format!("{bot} (project bot) had not finished answering when this session moved.")
            }
            Err(Missing::Unavailable) => {
                format!(
                    "The answer of {bot} (project bot) was no longer available when this session moved."
                )
            }
        };
        let question =
            attachments::with_names(format!("@{bot} {}", self.asked.question), &self.files);
        let asked = &self.asked.asked_at;
        let answered = self.answer.as_ref().map_or(asked, |a| &a.timestamp);
        [
            carried(ForkRole::User, question, asked),
            carried(ForkRole::Assistant, answer, answered),
        ]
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

fn carried(role: ForkRole, text: String, timestamp: &str) -> ForkRow {
    ForkRow {
        role,
        text,
        complete: true,
        timestamp: Some(timestamp.to_owned()),
    }
}

/// Where a row of the chat itself went.
pub(super) struct Copied {
    /// The message it came from, by position.
    pub(super) message: usize,
    /// Its place among the rows that travel.
    pub(super) row: usize,
    pub(super) prompt: bool,
}

/// `rows` with every exchange at its place.
pub(super) fn weave(
    rows: Vec<Row>,
    messages: &[ChatMessage],
    exchanges: &[Exchange],
) -> (Vec<ForkRow>, Vec<Copied>) {
    let mut placed: Vec<_> = exchanges
        .iter()
        .map(|exchange| (exchange.place(&rows, messages), exchange))
        .collect();
    placed.sort_by_key(|(at, _)| *at);
    let mut placed = placed.into_iter().peekable();
    let mut out = Vec::with_capacity(rows.len() + exchanges.len() * 2);
    let mut copied = Vec::with_capacity(rows.len());
    for (index, row) in rows.into_iter().enumerate() {
        while let Some((_, exchange)) = placed.next_if(|(at, _)| *at <= index) {
            out.extend(exchange.rows());
        }
        copied.push(Copied {
            message: row.message,
            row: out.len(),
            prompt: row.role == ForkRole::User,
        });
        out.push(carried(
            row.role,
            super::attachments::annotate(row.text, row.role, &messages[row.message]),
            &messages[row.message].timestamp,
        ));
    }
    out.extend(placed.flat_map(|(_, exchange)| exchange.rows()));
    (out, copied)
}
