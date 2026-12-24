use super::history::Reviewed;
use super::rows::{Row, project_rows};
use super::title::listed_title;
use crate::{ctx::AppCtx, respond::ApiError};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use mainframe_db::branch_sources::Source;
use mainframe_types::{
    chat::{Chat, ChatMessage, ChatStatus},
    private_fork::{ForkRole, MAX_FORK_BODY_BYTES, MAX_FORK_ROWS},
};
use serde::Serialize;
use sha2::{Digest, Sha256};

#[derive(Serialize)]
pub(super) struct Frame {
    pub title: String,
    rows: Vec<Row>,
    pub revision: String,
    /// The title Cloud may list. Viewers get `title` over the encrypted stream instead.
    #[serde(skip)]
    pub listed: Option<String>,
}

fn encode(value: impl Serialize) -> Result<Vec<u8>, ApiError> {
    serde_json::to_vec(&value)
        .map_err(|_| ApiError::Conflict("Couldn’t read this conversation.".into()))
}

fn fingerprint(value: impl Serialize) -> Result<String, ApiError> {
    Ok(URL_SAFE_NO_PAD.encode(Sha256::digest(encode(value)?)))
}

impl Frame {
    pub fn fits(&self) -> Result<bool, ApiError> {
        Ok(self.rows.len() <= MAX_FORK_ROWS && encode(self)?.len() <= MAX_FORK_BODY_BYTES)
    }

    pub fn bytes(&self) -> Result<Vec<u8>, ApiError> {
        if !self.fits()? {
            return Err(ApiError::Conflict(
                "This conversation is too large to share. Start a shorter branch.".into(),
            ));
        }
        encode(self)
    }

    /// The first `count` rows as the owner reviewed them, for [`Self::reviewed`].
    pub fn anchor(&self, count: usize) -> Result<String, ApiError> {
        let rows = self
            .rows
            .get(..count)
            .ok_or_else(|| ApiError::Conflict("Shared history is incomplete.".into()))?;
        serde_json::to_string(&Reviewed::of(rows)).map_err(|_| unreadable())
    }

    pub fn count(&self) -> usize {
        self.rows
            .iter()
            .take_while(|r| r.complete || r.role == ForkRole::User)
            .count()
    }

    pub fn is_empty(&self) -> bool {
        self.rows.is_empty()
    }

    pub fn reviewed(&self, source: &Source) -> bool {
        serde_json::from_str::<Reviewed>(&source.prefix)
            .is_ok_and(|reviewed| reviewed.holds(&self.rows))
    }
}

pub(super) fn shareable(chat: &Chat) -> bool {
    !(chat.no_project
        || chat.temporary
        || chat.automation_run_id.is_some()
        || chat.status == ChatStatus::Archived)
}

pub(super) fn assemble(
    chat: &Chat,
    messages: &[ChatMessage],
    running: bool,
) -> Result<Frame, ApiError> {
    let rows = project_rows(messages, running).rows;
    let title = chat
        .title
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Shared session")
        .chars()
        .take(200)
        .collect::<String>();
    let revision = fingerprint((&title, &rows))?;
    let listed = listed_title(chat.title.as_deref(), &rows);
    Ok(Frame {
        title,
        rows,
        revision,
        listed,
    })
}

pub(super) async fn snapshot(
    ctx: &AppCtx,
    id: &str,
    project: Option<&str>,
) -> Result<Frame, ApiError> {
    let manager = &ctx.chat.chat_manager;
    let chat = manager
        .try_get_chat(id)
        .map_err(|_| unreadable())?
        .ok_or_else(ApiError::chat_not_found)?;
    if project.is_some_and(|p| p != chat.project_id) || !shareable(&chat) {
        return Err(ApiError::Conflict(
            "Open an active project session to share.".into(),
        ));
    }
    let messages = manager
        .try_get_messages(id, false)
        .await
        .map_err(|_| unreadable())?;
    let frame = assemble(&chat, &messages, manager.is_chat_working(id))?;
    if frame.rows.first().is_none_or(|r| r.role != ForkRole::User) {
        return Err(ApiError::Conflict(
            "Send a message before sharing this session.".into(),
        ));
    }
    frame.bytes()?;
    Ok(frame)
}

fn unreadable() -> ApiError {
    ApiError::Unavailable("Couldn’t read this conversation. Try again.".into())
}

#[cfg(test)]
mod tests;
