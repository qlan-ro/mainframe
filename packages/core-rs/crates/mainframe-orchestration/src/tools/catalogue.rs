//! Which tools there are, and who sees which.

use std::sync::Arc;

use serde_json::Value;

use super::{
    ToolDef, artifact_create, artifact_read, artifact_update, capabilities, chat_interrupt,
    chat_launch, chat_list, chat_move_propose, chat_read, chat_send, chat_wait, computer,
    computer_run, computer_use, credential_list, credential_request, delegate_task,
    env_key_request, handoff_propose, html_render, result_show, task_status,
};
use crate::calls::CallCtx;
use crate::computer_access::ComputerTools;
use crate::errors::{ToolError, tool_failure, tool_success};
use crate::ports::BotKind;
use crate::service::OrchestrationService;

/// The catalogue, in `tools/list` order.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Tool {
    Capabilities,
    ChatList,
    ChatRead,
    ChatWait,
    ChatLaunch,
    ChatSend,
    ChatInterrupt,
    DelegateTask,
    TaskStatus,
    TaskCancel,
    HtmlRender,
    ResultShow,
    ArtifactCreate,
    ArtifactRead,
    ArtifactUpdate,
    HandoffPropose,
    ChatMovePropose,
    ComputerStatus,
    ComputerRequestApp,
    ComputerObserve,
    ComputerAct,
    ComputerRelease,
    ComputerRun,
    CredentialList,
    CredentialRequest,
    EnvKeyRequest,
}

impl Tool {
    pub(crate) const ALL: [Self; 26] = [
        Self::Capabilities,
        Self::ChatList,
        Self::ChatRead,
        Self::ChatWait,
        Self::ChatLaunch,
        Self::ChatSend,
        Self::ChatInterrupt,
        Self::DelegateTask,
        Self::TaskStatus,
        Self::TaskCancel,
        Self::HtmlRender,
        Self::ResultShow,
        Self::ArtifactCreate,
        Self::ArtifactRead,
        Self::ArtifactUpdate,
        Self::HandoffPropose,
        Self::ChatMovePropose,
        Self::ComputerStatus,
        Self::ComputerRequestApp,
        Self::ComputerObserve,
        Self::ComputerAct,
        Self::ComputerRelease,
        Self::ComputerRun,
        Self::CredentialList,
        Self::CredentialRequest,
        Self::EnvKeyRequest,
    ];

    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Capabilities => "capabilities",
            Self::ChatList => "chat_list",
            Self::ChatRead => "chat_read",
            Self::ChatWait => "chat_wait",
            Self::ChatLaunch => "chat_launch",
            Self::ChatSend => "chat_send",
            Self::ChatInterrupt => "chat_interrupt",
            Self::DelegateTask => "delegate_task",
            Self::TaskStatus => "task_status",
            Self::TaskCancel => "task_cancel",
            Self::HtmlRender => "html_render",
            Self::ResultShow => "result_show",
            Self::ArtifactCreate => "artifact_create",
            Self::ArtifactRead => "artifact_read",
            Self::ArtifactUpdate => "artifact_update",
            Self::HandoffPropose => "handoff_propose",
            Self::ChatMovePropose => "chat_move_propose",
            Self::ComputerStatus => "computer_status",
            Self::ComputerRequestApp => "computer_request_app",
            Self::ComputerObserve => "computer_observe",
            Self::ComputerAct => "computer_act",
            Self::ComputerRelease => "computer_release",
            Self::ComputerRun => "computer_run",
            Self::CredentialList => "credential_list",
            Self::CredentialRequest => "credential_request",
            Self::EnvKeyRequest => "env_key_request",
        }
    }

    /// Everything else reaches other chats, or needs someone who sees them.
    pub(crate) fn open_to_shared_bots(self) -> bool {
        matches!(
            self,
            Self::Capabilities
                | Self::HtmlRender
                | Self::ArtifactCreate
                | Self::ArtifactRead
                | Self::ArtifactUpdate
        )
    }

    pub(crate) fn is_computer(self) -> bool {
        self.name().starts_with("computer_")
    }

    /// All a chat that works on a Computer Use goal has.
    pub(crate) fn serves_goal(self) -> bool {
        matches!(self, Self::ComputerObserve | Self::ComputerAct)
    }

    fn shown_with(self, computer: ComputerTools) -> bool {
        match computer {
            ComputerTools::Worker => self.serves_goal(),
            ComputerTools::None => !self.is_computer(),
            ComputerTools::Own => self != Self::ComputerRun,
            ComputerTools::Goals => !self.serves_goal() && self != Self::ComputerRequestApp,
        }
    }

    /// The `tools/call` result. A tool that shows the screen builds its own.
    pub(crate) fn envelope(self, outcome: Result<Value, ToolError>) -> Value {
        match (self, outcome) {
            (Self::ComputerObserve | Self::ComputerAct, Ok(result)) => result,
            (Self::ComputerObserve | Self::ComputerAct, Err(err)) => computer_use::failure(&err),
            (_, Ok(result)) => tool_success(result),
            (_, Err(err)) => tool_failure(&err),
        }
    }

    pub(crate) fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|tool| tool.name() == name)
    }

    fn definition(self) -> ToolDef {
        match self {
            Self::Capabilities => capabilities::definition(),
            Self::ChatList => chat_list::definition(),
            Self::ChatRead => chat_read::definition(),
            Self::ChatWait => chat_wait::definition(),
            Self::ChatLaunch => chat_launch::definition(),
            Self::ChatSend => chat_send::definition(),
            Self::ChatInterrupt => chat_interrupt::definition(),
            Self::DelegateTask => delegate_task::definition(),
            Self::TaskStatus => task_status::status_definition(),
            Self::TaskCancel => task_status::cancel_definition(),
            Self::HtmlRender => html_render::definition(),
            Self::ResultShow => result_show::definition(),
            Self::ArtifactCreate => artifact_create::definition(),
            Self::ArtifactRead => artifact_read::definition(),
            Self::ArtifactUpdate => artifact_update::definition(),
            Self::HandoffPropose => handoff_propose::definition(),
            Self::ChatMovePropose => chat_move_propose::definition(),
            Self::ComputerStatus => computer::status_definition(),
            Self::ComputerRequestApp => computer::request_definition(),
            Self::ComputerObserve => computer_use::observe_definition(),
            Self::ComputerAct => computer_use::act_definition(),
            Self::ComputerRelease => computer::release_definition(),
            Self::ComputerRun => computer_run::definition(),
            Self::CredentialList => credential_list::definition(),
            Self::CredentialRequest => credential_request::definition(),
            Self::EnvKeyRequest => env_key_request::definition(),
        }
    }

    pub(crate) async fn run(
        self,
        svc: &Arc<OrchestrationService>,
        ctx: &CallCtx,
        args: Value,
    ) -> Result<Value, ToolError> {
        match self {
            Self::Capabilities => capabilities::run(svc, ctx, args).await,
            Self::ChatList => chat_list::run(svc, ctx, args).await,
            Self::ChatRead => chat_read::run(svc, ctx, args).await,
            Self::ChatWait => chat_wait::run(svc, ctx, args).await,
            Self::ChatLaunch => chat_launch::run(svc, ctx, args).await,
            Self::ChatSend => chat_send::run(svc, ctx, args).await,
            Self::ChatInterrupt => chat_interrupt::run(svc, ctx, args).await,
            Self::DelegateTask => delegate_task::run(svc, ctx, args).await,
            Self::TaskStatus => task_status::run_status(svc, ctx, args).await,
            Self::TaskCancel => task_status::run_cancel(svc, ctx, args).await,
            Self::HtmlRender => html_render::run(svc, ctx, args).await,
            Self::ResultShow => result_show::run(svc, ctx, args).await,
            Self::ArtifactCreate => artifact_create::run(svc, ctx, args).await,
            Self::ArtifactRead => artifact_read::run(svc, ctx, args).await,
            Self::ArtifactUpdate => artifact_update::run(svc, ctx, args).await,
            Self::HandoffPropose => handoff_propose::run(svc, ctx, args).await,
            Self::ChatMovePropose => chat_move_propose::run(svc, ctx, args).await,
            Self::ComputerStatus => computer::run_status(svc, ctx, args).await,
            Self::ComputerRequestApp => computer::run_request(svc, ctx, args).await,
            Self::ComputerObserve => computer_use::run_observe(svc, ctx, args).await,
            Self::ComputerAct => computer_use::run_act(svc, ctx, args).await,
            Self::ComputerRelease => computer::run_release(svc, ctx, args).await,
            Self::ComputerRun => computer_run::run(svc, ctx, args).await,
            Self::CredentialList => credential_list::run(svc, ctx, args).await,
            Self::CredentialRequest => credential_request::run(svc, ctx, args).await,
            Self::EnvKeyRequest => env_key_request::run(svc, ctx, args).await,
        }
    }
}

/// The catalogue a caller sees: `handoff_propose` only in a project's Home,
/// `result_show` only for a private bot, `chat_move_propose` anywhere but a
/// bot's conversation, of the computer tools
/// those of `computer`, and in a shared bot's only what
/// [`Tool::open_to_shared_bots`] allows.
#[must_use]
pub(crate) fn list(home: bool, bot: Option<BotKind>, computer: ComputerTools) -> Vec<Value> {
    Tool::ALL
        .into_iter()
        .filter(|tool| home || *tool != Tool::HandoffPropose)
        .filter(|tool| bot == Some(BotKind::Private) || *tool != Tool::ResultShow)
        .filter(|tool| bot.is_none() || *tool != Tool::ChatMovePropose)
        .filter(|tool| tool.shown_with(computer))
        .filter(|tool| bot != Some(BotKind::Shared) || tool.open_to_shared_bots())
        .map(|tool| tool.definition().to_json(tool))
        .collect()
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;

    #[test]
    fn every_name_resolves_to_its_own_tool() {
        for tool in Tool::ALL {
            assert_eq!(Tool::from_name(tool.name()), Some(tool));
        }
        assert_eq!(Tool::from_name("chat_delete"), None);
    }

    #[test]
    fn every_tool_is_listed_once_with_closed_schemas_and_annotations() {
        let mut tools = list(true, None, ComputerTools::Own);
        tools.push(Tool::ResultShow.definition().to_json(Tool::ResultShow));
        tools.push(Tool::ComputerRun.definition().to_json(Tool::ComputerRun));
        let names: HashSet<_> = tools.iter().map(|t| t["name"].as_str()).collect();
        assert_eq!(names.len(), tools.len());
        for tool in &tools {
            assert_eq!(tool["inputSchema"]["type"], "object");
            assert_eq!(tool["inputSchema"]["additionalProperties"], false);
            let leaves = tool["name"] == "credential_request";
            assert_eq!(tool["annotations"]["openWorldHint"], leaves);
            assert!(tool.get("outputSchema").is_none());
            assert!(tool["description"].as_str().is_some_and(|d| !d.is_empty()));
        }
    }

    #[test]
    fn read_tools_are_marked_read_only() {
        for tool in Tool::ALL {
            let read = matches!(
                tool,
                Tool::Capabilities
                    | Tool::ChatList
                    | Tool::ChatRead
                    | Tool::ChatWait
                    | Tool::TaskStatus
                    | Tool::ArtifactRead
                    | Tool::ComputerStatus
                    | Tool::ComputerObserve
                    | Tool::CredentialList
            );
            assert_eq!(tool.definition().read_only, read, "{}", tool.name());
        }
    }
}
