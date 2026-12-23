//! The tool catalogue. Each tool module owns its definition (what the model
//! sees), its input struct, and its handler.

use serde_json::{Value, json};

use crate::calls::CallCtx;
use crate::errors::{ToolError, tool_failure, tool_success};
use crate::ports::BotKind;
use crate::ports::ChatView;
use crate::service::OrchestrationService;
use crate::state::ChatState;

mod artifact_create;
mod artifact_read;
mod artifact_update;
mod capabilities;
mod chat_interrupt;
mod chat_launch;
mod chat_list;
mod chat_move_propose;
mod chat_read;
pub mod chat_read_items;
mod chat_send;
mod chat_wait;
mod computer;
mod computer_use;
mod credential_list;
mod credential_request;
mod delegate_task;
mod effort;
mod handoff_propose;
mod html_render;
mod launch_common;
mod task_status;

/// What `tools/list` says about one tool.
struct ToolDef {
    title: &'static str,
    description: &'static str,
    input_schema: Value,
    read_only: bool,
    destructive: bool,
    idempotent: bool,
}

impl ToolDef {
    fn to_json(&self, tool: Tool) -> Value {
        let name = tool.name();
        json!({
            "name": name,
            "title": self.title,
            "description": self.description,
            "inputSchema": self.input_schema,
            "annotations": {
                "title": self.title,
                "readOnlyHint": self.read_only,
                "destructiveHint": self.destructive,
                "idempotentHint": self.idempotent,
                "openWorldHint": tool == Tool::CredentialRequest,
            },
        })
    }
}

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
    CredentialList,
    CredentialRequest,
}

impl Tool {
    pub(crate) const ALL: [Self; 23] = [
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
        Self::CredentialList,
        Self::CredentialRequest,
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
            Self::CredentialList => "credential_list",
            Self::CredentialRequest => "credential_request",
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
            Self::CredentialList => credential_list::definition(),
            Self::CredentialRequest => credential_request::definition(),
        }
    }

    pub(crate) async fn run(
        self,
        svc: &OrchestrationService,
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
            Self::CredentialList => credential_list::run(svc, ctx, args).await,
            Self::CredentialRequest => credential_request::run(svc, ctx, args).await,
        }
    }
}

/// The catalogue a caller sees: `handoff_propose` only in a project's Home,
/// `chat_move_propose` anywhere but a bot's conversation, the computer tools
/// only with `computer`, and in a shared bot's only what
/// [`Tool::open_to_shared_bots`] allows.
#[must_use]
pub(crate) fn list(home: bool, bot: Option<BotKind>, computer: bool) -> Vec<Value> {
    Tool::ALL
        .into_iter()
        .filter(|tool| home || *tool != Tool::HandoffPropose)
        .filter(|tool| bot.is_none() || *tool != Tool::ChatMovePropose)
        .filter(|tool| computer || !tool.is_computer())
        .filter(|tool| bot != Some(BotKind::Shared) || tool.open_to_shared_bots())
        .map(|tool| tool.definition().to_json(tool))
        .collect()
}

/// One derivation for every reader: a task row makes a child `delegated`, a
/// temporary child is a side chat (never listed), any other child a `fork`.
fn lineage(chat: &ChatView) -> Value {
    match (&chat.task_id, &chat.parent_chat_id, chat.temporary) {
        (Some(_), _, _) => json!("delegated"),
        (None, Some(_), false) => json!("fork"),
        _ => Value::Null,
    }
}

/// The `ChatSummary` shape shared by `chat_list` and `chat_launch`.
pub(crate) fn chat_summary(chat: &ChatView, state: ChatState) -> Value {
    json!({
        "chatId": chat.id,
        "projectId": chat.project_id,
        "title": chat.title,
        "adapterId": chat.adapter_id,
        "model": chat.model,
        "permissionMode": chat.permission_mode,
        "planMode": chat.plan_mode,
        "state": state,
        "parentChatId": chat.parent_chat_id,
        "lineage": lineage(chat),
        "createdByChatId": chat.created_by_chat_id,
        "taskId": chat.task_id,
        "worktreePath": chat.worktree_path,
        "branchName": chat.branch_name,
        "createdAt": chat.created_at,
        "updatedAt": chat.updated_at,
    })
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
        let tools = list(true, None, true);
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
