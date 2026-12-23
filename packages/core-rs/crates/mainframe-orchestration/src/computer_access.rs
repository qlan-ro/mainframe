//! Which chats may have Computer Use, and what their permission mode allows.
//! The approval itself is the person's, in the signed helper.

use std::sync::Arc;

use mainframe_computer::{ComputerError, ComputerUse};
use mainframe_types::computer::{ComputerMode, ComputerState};
use mainframe_types::settings::ExecutionMode;

use crate::calls::CallCtx;
use crate::errors::{ErrorCode, PortError, ToolError};
use crate::ports::{BotKind, ChatView};
use crate::service::OrchestrationService;

const NOT_HERE: &str = "Computer Use isn't available on this computer.";
const DELEGATED: &str = "A delegated chat can't use the computer. Report back what needs testing, \
    so the chat that delegated this can ask for the app.";
const AUTOMATION: &str = "An automation run can't use the computer, because nobody is there to \
    approve it.";
const SKIPS_APPROVALS: &str = "Computer Use doesn't work while this chat skips all approvals. Ask \
    the user to choose another permission mode.";
const PLAN_CONTROL: &str = "In plan mode you can only look. Ask with mode seeOnly, and act once \
    the plan is approved.";

pub(crate) fn unavailable(message: impl Into<String>) -> ToolError {
    ToolError::new(ErrorCode::ComputerUnavailable, message)
}

impl From<ComputerError> for ToolError {
    fn from(error: ComputerError) -> Self {
        unavailable(error.to_string())
    }
}

/// Why `chat` can never have Computer Use. A side chat and a temporary one can.
fn barred(chat: &ChatView) -> Option<&'static str> {
    let created = chat.parent_chat_id.is_some() && chat.parent_chat_id == chat.created_by_chat_id;
    if chat.task_id.is_some() || created {
        return Some(DELEGATED);
    }
    chat.automation.then_some(AUTOMATION)
}

/// Refuses what `chat`'s permission mode rules out for an approval of `mode`.
pub(crate) fn check_mode(chat: &ChatView, mode: ComputerMode) -> Result<(), ToolError> {
    if chat.permission_mode == ExecutionMode::Yolo {
        return Err(unavailable(SKIPS_APPROVALS));
    }
    if chat.plan_mode && mode != ComputerMode::SeeOnly {
        return Err(unavailable(PLAN_CONTROL));
    }
    Ok(())
}

impl OrchestrationService {
    /// Gives chats Computer Use (daemon boot, once). Until then no chat has it.
    pub fn attach_computer(&self, computer: Arc<ComputerUse>) {
        if self.computer.set(computer).is_err() {
            tracing::error!("Computer Use was attached twice");
        }
    }

    #[must_use]
    pub fn computer(&self) -> Option<&Arc<ComputerUse>> {
        self.computer.get()
    }

    /// Where Computer Use stands for `chat_id`; off for a chat that can't have it.
    pub async fn computer_state(&self, chat_id: &str) -> Result<ComputerState, PortError> {
        let Some(computer) = self.computer() else {
            return Ok(ComputerState::Off);
        };
        let shared = self.move_requests.bot_kind(chat_id).await? == Some(BotKind::Shared);
        let chat = self.port.chat(chat_id).await?;
        if shared || chat.is_none_or(|chat| barred(&chat).is_some()) {
            return Ok(ComputerState::Off);
        }
        Ok(computer.state_of(chat_id).await)
    }

    /// Whether `tools/list` shows the computer tools to `chat_id`.
    pub(crate) async fn computer_offered(&self, chat_id: &str, bot: Option<BotKind>) -> bool {
        let Some(computer) = self.computer() else {
            return false;
        };
        let chat = self.port.chat(chat_id).await;
        let allowed = matches!(chat, Ok(Some(chat)) if barred(&chat).is_none());
        allowed && bot != Some(BotKind::Shared) && computer.offered().await
    }

    /// The person wrote to `chat_id`, which lifts what their Stop refused.
    pub fn person_spoke(&self, chat_id: &str) {
        if let Some(computer) = self.computer() {
            computer.person_spoke(chat_id);
        }
    }

    /// Computer Use for the calling chat, which need not be mid-turn.
    pub(crate) async fn caller_computer(
        &self,
        ctx: &CallCtx,
    ) -> Result<&Arc<ComputerUse>, ToolError> {
        let computer = self.computer().ok_or_else(|| unavailable(NOT_HERE))?;
        if let Some(reason) = barred(&self.caller_chat(ctx).await?) {
            return Err(unavailable(reason));
        }
        Ok(computer)
    }

    /// Refuses a look or an action the caller's mode rules out for the
    /// approval it holds.
    pub(crate) async fn check_held_mode(
        &self,
        ctx: &CallCtx,
        computer: &ComputerUse,
    ) -> Result<(), ToolError> {
        let caller = self.active_caller(ctx).await?;
        let held = match computer.state_of(&caller.id).await {
            ComputerState::Active { mode, .. } => mode,
            _ => ComputerMode::SeeOnly,
        };
        check_mode(&caller, held)
    }
}
