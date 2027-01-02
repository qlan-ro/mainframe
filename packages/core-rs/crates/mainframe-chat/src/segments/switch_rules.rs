//! When a chat may not switch provider, checked in the spec's refusal order.
//! The UI disables the provider tabs with the same copy.

use mainframe_types::adapter::AdapterInfo;
use mainframe_types::http_status::{HttpStatus, StatusKind};
use mainframe_types::seam_error::SeamError;

use crate::config_manager::ConfigError;
use mainframe_types::chat::{Chat, DisplayStatus, ProcessState};

#[derive(Debug, thiserror::Error)]
pub enum SwitchError {
    #[error("Session {0} not found")]
    NotFound(String),
    #[error("{0} isn't installed")]
    NotInstalled(String),
    #[error("{model} isn't a {name} model")]
    UnknownModel { model: String, name: String },
    #[error("Side chats keep their parent's provider")]
    SideChat,
    #[error("Temporary sessions can't switch providers")]
    Temporary,
    #[error("Wait for the current turn to finish or interrupt it")]
    TurnInFlight,
    #[error("Send or cancel queued messages before switching providers")]
    Queued,
    #[error(
        "{0} is still running background agents or commands, and switching would end them. \
         Wait for them to finish, or press Stop, then switch."
    )]
    BackgroundWork(String),
    #[error("{provider} has work scheduled in this session, and switching ends it: {titles}")]
    Scheduled { provider: String, titles: String },
    /// The deps impl has no segment store.
    #[error("Provider switching is unavailable")]
    Unavailable,
    #[error("Couldn't switch this fork before its first message")]
    UnsentFork,
    #[error("Chat {0} has no active segment")]
    NoActiveSegment(String),
    /// Applying the new provider to a chat that has not sent yet failed.
    #[error(transparent)]
    Config(#[from] ConfigError),
    /// The segment store refused the switch's transaction.
    #[error(transparent)]
    Store(#[from] SeamError),
}

impl HttpStatus for SwitchError {
    /// The HTTP status the route answers with.
    fn status_kind(&self) -> StatusKind {
        match self {
            Self::NotFound(_) => StatusKind::NotFound,
            Self::NotInstalled(_) | Self::UnknownModel { .. } => StatusKind::Unprocessable,
            Self::Unavailable
            | Self::UnsentFork
            | Self::NoActiveSegment(_)
            | Self::Config(_)
            | Self::Store(_) => StatusKind::Internal,
            Self::SideChat
            | Self::Temporary
            | Self::TurnInFlight
            | Self::Queued
            | Self::BackgroundWork(_)
            | Self::Scheduled { .. } => StatusKind::Conflict,
        }
    }
}

/// Everything the refusal checks read, gathered on fresh state.
pub struct SwitchCheck<'a> {
    /// The enriched chat (display status and background activity set).
    pub chat: &'a Chat,
    pub target_id: &'a str,
    pub target: Option<&'a AdapterInfo>,
    pub model: Option<&'a str>,
    pub queued: usize,
    /// The session runs commands or agents that only the provider knows about.
    pub session_works: bool,
    /// Timers the switch would end and the person has not agreed to lose.
    pub scheduled: &'a [String],
    /// The current provider's display name, for the background-work copy.
    pub from_name: &'a str,
}

/// `None` and `"default"` both mean "the adapter's default model".
pub(crate) fn is_default_model(model: Option<&str>) -> bool {
    model.is_none_or(|m| m.is_empty() || m == "default")
}

pub fn check_switch_allowed(c: &SwitchCheck<'_>) -> Result<(), SwitchError> {
    let target = c.target.filter(|t| t.installed).ok_or_else(|| {
        SwitchError::NotInstalled(c.target.map_or(c.target_id, |t| &t.name).to_string())
    })?;
    if let Some(model) = c.model.filter(|m| !is_default_model(Some(m)))
        && !target.models.iter().any(|m| m.id == model)
    {
        return Err(SwitchError::UnknownModel {
            model: model.to_string(),
            name: target.name.clone(),
        });
    }
    if c.chat.temporary && c.chat.parent_chat_id.as_ref().is_some_and(Option::is_some) {
        return Err(SwitchError::SideChat);
    }
    if c.chat.temporary {
        return Err(SwitchError::Temporary);
    }
    let working = c.chat.process_state == Some(Some(ProcessState::Working));
    let waiting = c.chat.display_status == Some(DisplayStatus::Waiting);
    if working || waiting {
        return Err(SwitchError::TurnInFlight);
    }
    if c.queued > 0 {
        return Err(SwitchError::Queued);
    }
    let tasks = c.chat.background_activity.as_ref();
    if c.session_works
        || tasks.is_some_and(|a| a.tasks.iter().any(|task| task.recovered != Some(true)))
    {
        return Err(SwitchError::BackgroundWork(c.from_name.to_string()));
    }
    if !c.scheduled.is_empty() {
        return Err(SwitchError::Scheduled {
            provider: c.from_name.to_string(),
            titles: c.scheduled.join("; "),
        });
    }
    Ok(())
}
