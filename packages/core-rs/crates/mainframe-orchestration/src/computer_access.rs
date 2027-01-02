//! Which chats may have Computer Use, and what plan mode allows. The approval
//! itself is the person's, in the signed helper, also in a chat that skips
//! every other approval.

use std::sync::Arc;

use mainframe_computer::{Actor, ComputerError, ComputerUse};
use mainframe_types::computer::{ComputerMode, ComputerState};

use crate::calls::CallCtx;
use crate::errors::{ErrorCode, PortError, ToolError};
use crate::ports::{BotKind, ChatView};
use crate::service::OrchestrationService;

const NOT_HERE: &str = "Computer Use isn't available on this computer.";
const DELEGATED: &str = "A delegated chat, or one it opened, can't use the computer. Report back what needs testing, \
    so the chat that delegated this can ask for the app.";
const AUTOMATION: &str = "An automation run, or a chat it opened, can't use the computer, because \
    nobody is there to approve it.";
const PLAN_CONTROL: &str = "In plan mode you can only look. Ask with mode seeOnly, and act once \
    the plan is approved.";
const GOAL_OVER: &str = "Your approval for the app is over, because the goal ended, the app went \
    away or the person took over. Stop here and report what you did.";

/// The computer tools a chat sees.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ComputerTools {
    None,
    /// The chat's own model looks and acts. Always so in a temporary chat: the
    /// child of a goal is an ordinary one and would keep the pictures.
    Own,
    /// The chat gives goals to the model the person chose.
    Goals,
    /// The chat works on a goal and has nothing but the tools for it.
    Worker,
}

/// A chat that may use the computer, and whose approval it needs.
pub(crate) struct ComputerAccess<'a> {
    pub computer: &'a Arc<ComputerUse>,
    /// The chat the person approves the app for.
    pub root: ChatView,
    /// The caller, when it works on a goal of `root`.
    child: Option<String>,
}

impl ComputerAccess<'_> {
    pub(crate) fn actor(&self) -> Actor<'_> {
        Actor {
            chat_id: &self.root.id,
            child: self.child.as_deref(),
        }
    }

    /// `error` in words for the caller: a child can't ask for an app.
    pub(crate) fn refusal(&self, error: ComputerError) -> ToolError {
        match error {
            ComputerError::NoGrant if self.child.is_some() => unavailable(GOAL_OVER),
            other => other.into(),
        }
    }
}

pub(crate) fn unavailable(message: impl Into<String>) -> ToolError {
    ToolError::new(ErrorCode::ComputerUnavailable, message)
}

impl From<ComputerError> for ToolError {
    fn from(error: ComputerError) -> Self {
        unavailable(error.to_string())
    }
}

/// Refuses what plan mode rules out for an approval of `mode`.
pub(crate) fn check_mode(chat: &ChatView, mode: ComputerMode) -> Result<(), ToolError> {
    if chat.plan_mode && mode != ComputerMode::SeeOnly {
        return Err(unavailable(PLAN_CONTROL));
    }
    Ok(())
}

impl OrchestrationService {
    /// Why `chat` can never ask for Computer Use. A side chat and a temporary one can.
    async fn barred(&self, chat: &ChatView) -> Result<Option<&'static str>, PortError> {
        let opened = self.move_requests.opened_by(&chat.id).await?;
        if chat.task_id.is_some() || opened.task {
            return Ok(Some(DELEGATED));
        }
        Ok(opened.automation.then_some(AUTOMATION))
    }

    /// Gives chats Computer Use (daemon boot, once). Until then no chat has it.
    pub fn attach_computer(self: &Arc<Self>, computer: Arc<ComputerUse>) {
        let service = Arc::downgrade(self);
        computer.on_goal_over(move |over| {
            if let Some(service) = service.upgrade() {
                tokio::spawn(async move { service.end_goal(over).await });
            }
        });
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
        let Some(chat) = self.port.chat(chat_id).await? else {
            return Ok(ComputerState::Off);
        };
        if shared || self.barred(&chat).await?.is_some() {
            return Ok(ComputerState::Off);
        }
        Ok(computer.state_of(chat_id).await)
    }

    /// Which computer tools `tools/list` shows to `chat_id`.
    pub(crate) async fn computer_tools(
        &self,
        chat_id: &str,
        bot: Option<BotKind>,
    ) -> ComputerTools {
        // Unread, its calls are still refused in `refuse_beyond_goal`.
        if self.works_on_goal(chat_id, false).await {
            return ComputerTools::Worker;
        }
        let Some(computer) = self.computer() else {
            return ComputerTools::None;
        };
        let chat = self.port.chat(chat_id).await.ok().flatten();
        let Some(chat) = chat else {
            return ComputerTools::None;
        };
        if !matches!(self.barred(&chat).await, Ok(None)) {
            return ComputerTools::None;
        }
        if bot == Some(BotKind::Shared) || !computer.offered().await {
            ComputerTools::None
        } else if !chat.temporary && self.has_driver().await {
            ComputerTools::Goals
        } else {
            ComputerTools::Own
        }
    }

    /// The person wrote to `chat_id`, which lifts what their Stop refused.
    pub fn person_spoke(&self, chat_id: &str) {
        if let Some(computer) = self.computer() {
            computer.person_spoke(chat_id);
        }
    }

    /// Computer Use for the calling chat, which need not be mid-turn.
    pub(crate) async fn computer_access(
        &self,
        ctx: &CallCtx,
    ) -> Result<ComputerAccess<'_>, ToolError> {
        let computer = self.computer().ok_or_else(|| unavailable(NOT_HERE))?;
        let caller = self.caller_chat(ctx).await?;
        let (root, child) = match self.goal_of(&caller.id).await? {
            Some(task) if task.status.is_terminal() => return Err(unavailable(GOAL_OVER)),
            Some(task) => {
                let root = self.port.chat(&task.parent_chat_id).await?;
                let root = root.ok_or_else(|| unavailable(GOAL_OVER))?;
                (root, Some(caller.id))
            }
            None => (caller, None),
        };
        match self.barred(&root).await? {
            Some(reason) => Err(unavailable(reason)),
            None => Ok(ComputerAccess {
                computer,
                root,
                child,
            }),
        }
    }

    /// Refuses a look or an action from outside a live turn, by a provider the
    /// approval doesn't name, or against the plan mode of the chat that holds it.
    pub(crate) async fn check_use(
        &self,
        ctx: &CallCtx,
        access: &ComputerAccess<'_>,
    ) -> Result<(), ToolError> {
        let caller = self.active_caller(ctx).await?;
        let ComputerAccess { computer, root, .. } = access;
        if self.is_stopping(&root.id) {
            return Err(access.refusal(ComputerError::NoGrant));
        }
        let named = computer.provider_of(&root.id);
        if named.is_some_and(|named| named != caller.adapter_id) {
            return Err(access.refusal(ComputerError::NoGrant));
        }
        let held = match computer.state_of(&root.id).await {
            ComputerState::Active { mode, .. } => mode,
            _ => ComputerMode::SeeOnly,
        };
        check_mode(root, held)
    }
}
