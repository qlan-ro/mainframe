//! What a shared session is called in the lists of its audience. Cloud keeps this title, so words
//! somebody wrote in the conversation never become it.
use super::cloud::Cloud;
use super::{frame, rows::Row};
use crate::{
    ctx::AppCtx,
    respond::{ApiError, ok},
};
use axum::{
    extract::{Path, State},
    response::Response,
};
use mainframe_db::branch_sources::{self, Source};
use mainframe_types::{message_markers::visible_message_text, private_fork::ForkRole};
use serde::Serialize;
use std::sync::{Arc, Weak};

const LONGEST: usize = 200;

/// The chat's title, unless it is a placeholder: none yet, or the start of a message until a real one is made.
pub(super) fn listed_title(title: Option<&str>, rows: &[Row]) -> Option<String> {
    let title = title?.trim();
    let own = title.strip_suffix(" (fork)").unwrap_or(title);
    let mut prompts = rows.iter().filter(|row| row.role == ForkRole::User);
    if own.is_empty() || own == "Untitled" || prompts.any(|row| quotes(own, &row.text)) {
        return None;
    }
    Some(title.chars().take(LONGEST).collect())
}

fn quotes(title: &str, prompt: &str) -> bool {
    let mut original = prompt;
    while let Some((before, note)) =
        original.rsplit_once(crate::routes::session_moves::LEFT_ATTACHMENT)
    {
        if !note.ends_with(']') || note.contains('\n') {
            break;
        }
        original = before;
    }
    (original.len() != prompt.len() && matches_prompt(title, original))
        || matches_prompt(title, prompt)
}

fn matches_prompt(title: &str, prompt: &str) -> bool {
    let visible = visible_message_text(prompt);
    let prompt = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    match title.strip_suffix('\u{2026}') {
        Some(start) => prompt.contains(start),
        None => prompt == title,
    }
}

/// Keeps Cloud's copy of one share's title current.
pub(super) struct ListedTitle {
    sent: String,
    current: Option<String>,
}

impl ListedTitle {
    pub(super) fn of(source: &Source) -> Self {
        Self {
            sent: source.title.clone(),
            current: None,
        }
    }

    pub(super) fn wants(&mut self, title: Option<String>) {
        self.current = title;
    }

    /// Sends a title Cloud doesn't have yet. After a failure the next poll tries again.
    pub(super) async fn send(&mut self, ctx: &Weak<AppCtx>, cloud: &Cloud, source: &Source) {
        let Some(title) = self.current.clone().filter(|title| *title != self.sent) else {
            return;
        };
        if cloud.title(source, &title).await.is_err() {
            return;
        }
        self.sent.clone_from(&title);
        let Some(app) = ctx.upgrade() else { return };
        let (id, ticket) = (source.source_id.clone(), source.ticket.clone());
        let saved = app
            .core
            .db
            .call(move |db| branch_sources::set_title(db.connection(), &id, &ticket, &title));
        if let Err(error) = saved.await {
            tracing::warn!(%error, "sent title not saved, so a restart sends it again");
        }
    }
}

#[derive(Serialize)]
struct Listed {
    title: Option<String>,
}

/// The title Cloud would list for a chat, for the Share dialog.
pub(super) async fn title(
    State(ctx): State<Arc<AppCtx>>,
    Path((project, chat)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    super::validate(&ctx, &chat).await?;
    let frame = frame::snapshot(&ctx, &chat, Some(&project)).await?;
    Ok(ok(Listed {
        title: frame.listed,
    }))
}

#[cfg(test)]
mod tests;
