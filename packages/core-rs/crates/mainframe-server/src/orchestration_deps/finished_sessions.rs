//! `SessionArchive` over the chats: archives a session an agent started once its work is over,
//! for a bot that asks and for the weekly pass.

use std::sync::Arc;
use std::time::Duration;

use mainframe_chat::chat_manager::{ArchiveError, ChatManager, SendError};
use mainframe_db::started_sessions;
use mainframe_orchestration::errors::{PortError, ToolError};
use mainframe_orchestration::ports::{BoxFuture, SessionArchive};
use mainframe_runtime::ResolvedPath;
use mainframe_runtime::process::{cli_command, run_captured_limited};
use mainframe_types::adapter::DetectedPr;
use mainframe_types::chat::{Chat, ChatStatus};
use serde::Deserialize;

use crate::db::Db;
use crate::routes::session_moves::eligible;

const GH_TIMEOUT: Duration = Duration::from_secs(10);
const GH_OUTPUT_LIMIT: usize = 64 * 1024;

#[derive(Deserialize, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
enum PrState {
    Open,
    Closed,
    Merged,
}

#[derive(Deserialize)]
struct PrView {
    state: PrState,
}

pub(crate) struct FinishedSessions {
    chats: Arc<ChatManager>,
    db: Db,
    path: ResolvedPath,
}

fn stays(reason: impl Into<String>) -> PortError {
    PortError::Public(ToolError::invalid(reason))
}

fn internal(error: impl std::fmt::Display) -> PortError {
    PortError::Internal(format!("session archive: {error}"))
}

fn kept(error: ArchiveError) -> PortError {
    match error {
        ArchiveError::Unchecked(source) => internal(source),
        other => stays(other.to_string()),
    }
}

impl FinishedSessions {
    pub(crate) fn new(chats: Arc<ChatManager>, db: Db, path: ResolvedPath) -> Self {
        Self { chats, db, path }
    }

    fn chat(&self, chat_id: &str) -> Result<Chat, PortError> {
        let chat = self.chats.try_get_chat(chat_id).map_err(internal)?;
        chat.ok_or_else(|| stays(format!("No chat {chat_id}.")))
    }

    /// The weekly rule's archive: a session the person has open stays.
    pub(crate) async fn archive_left_alone(&self, chat_id: &str) -> Result<(), PortError> {
        self.chats.finished_session(chat_id).map_err(kept)?;
        let closed = self.closed_prs(chat_id).await?;
        if self.chats.is_on_screen(chat_id) {
            return Err(stays("The user has it open."));
        }
        self.archive(chat_id, &closed).await
    }

    async fn created_prs(&self, chat_id: &str) -> Result<Vec<DetectedPr>, PortError> {
        let id = chat_id.to_owned();
        let read = self
            .db
            .call(move |db| started_sessions::created_prs(db.connection(), &id));
        read.await.map_err(internal)
    }

    async fn closed_prs(&self, chat_id: &str) -> Result<Vec<String>, PortError> {
        let prs = self.created_prs(chat_id).await?;
        for pr in &prs {
            self.check_closed(pr).await?;
        }
        Ok(prs.into_iter().map(|pr| pr.url).collect())
    }

    async fn archive(&self, chat_id: &str, closed: &[String]) -> Result<(), PortError> {
        if self.chat(chat_id)?.status == ChatStatus::Archived {
            return Ok(());
        }
        let id = chat_id.to_owned();
        let bot = self.db.call(move |db| eligible::bot_kind(db, &id));
        if bot.await.map_err(internal)?.is_some() {
            return Err(stays("This is a bot’s conversation."));
        }
        let seen = self.chats.finished_session(chat_id).map_err(kept)?;
        // One found since the check doesn't count as activity in the chat.
        let prs = self.created_prs(chat_id).await?;
        if prs.iter().any(|pr| !closed.contains(&pr.url)) {
            return Err(stays("It just created a pull request."));
        }
        let archived = self.chats.archive_finished_session(chat_id, &seen).await;
        archived.map_err(kept)
    }

    async fn check_closed(&self, pr: &DetectedPr) -> Result<(), PortError> {
        let name = format!("{}/{}#{}", pr.owner, pr.repo, pr.number);
        match self.pr_state(&pr.url).await {
            Ok(PrState::Open) => Err(stays(format!("Its pull request {name} is still open."))),
            Ok(PrState::Closed | PrState::Merged) => Ok(()),
            Err(error) => {
                tracing::debug!(pr = name, error, "could not read a pull request's state");
                Err(stays(format!(
                    "Mainframe couldn’t check whether its pull request {name} is merged."
                )))
            }
        }
    }

    async fn pr_state(&self, url: &str) -> Result<PrState, String> {
        let gh = self.path.find("gh").ok_or("gh is not installed")?;
        let mut command = cli_command(&gh.to_string_lossy(), &self.path);
        command
            .args(["pr", "view", "--json", "state", "--", url])
            .env("GH_PROMPT_DISABLED", "1")
            .env("GH_NO_UPDATE_NOTIFIER", "1");
        let output = run_captured_limited(command, Some(GH_TIMEOUT), GH_OUTPUT_LIMIT)
            .await
            .map_err(|error| error.to_string())?;
        if !output.status.success() {
            return Err(format!("gh ended with {}", output.status));
        }
        let view: PrView =
            serde_json::from_slice(&output.stdout).map_err(|error| error.to_string())?;
        Ok(view.state)
    }
}

impl SessionArchive for FinishedSessions {
    fn closed_prs<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<Vec<String>, PortError>> {
        Box::pin(self.closed_prs(chat_id))
    }

    fn archive_finished<'a>(
        &'a self,
        chat_id: &'a str,
        closed: &'a [String],
    ) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(self.archive(chat_id, closed))
    }

    fn restore<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(async move {
            if self.chat(chat_id)?.directory_missing == Some(true) {
                return Err(stays(
                    "This session is archived and its folder is gone, so it can’t go on. Start a \
                     new session.",
                ));
            }
            self.chats
                .refuse_if_read_only(chat_id)
                .map_err(|error| match error {
                    SendError::Adapter(refusal) => stays(refusal.to_string()),
                    other => internal(other),
                })?;
            let restored = self.chats.unarchive_chat(chat_id);
            restored
                .map(drop)
                .ok_or_else(|| internal("the session was not restored"))
        })
    }
}

#[cfg(test)]
#[path = "finished_sessions_tests.rs"]
mod tests;
