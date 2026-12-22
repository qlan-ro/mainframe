//! A sub-agent launch: what a `subagent` tool call says of the child it
//! starts, and how its status ends the child's work.

use std::path::Path;

use mainframe_types::acp::content::ContentBlock;
use mainframe_types::acp::extensions::{CompletionStatus, ITEM_CREATED_META_KEY};
use mainframe_types::acp::tool_call::{ToolCallContent, ToolCallStatus};
use mainframe_types::acp::update::{
    IdleStateUpdate, SessionMessage, SessionState, SessionUpdate, StopReason, SubagentUpdate,
};
use serde_json::{Value, json};

use super::frame::View;
use crate::encoder::turns::agent_launched;
use crate::namespace::merge_namespace;

pub(super) struct Launch {
    /// The provider's id for the launching call.
    pub source: String,
    title: Option<String>,
    /// The agent type the parent chose (`subagent_type`).
    role: Option<String>,
    /// Set only when the launch moved the child out of the parent's directory.
    cwd: Option<String>,
    prompt: String,
    /// The call returns once the child starts, so its result does not end it.
    background: bool,
    /// How the child's latest work ended, once something reported it.
    pub ended: Option<StopReason>,
    /// The latest sub-agent round seen among the child's items.
    pub round: Option<u64>,
}

/// What a report on a launch means for its child's work.
pub(super) enum End {
    Ended(StopReason),
    /// The launch runs again (a re-delegated card).
    Reopened,
}

impl Launch {
    /// The child a `subagent` call starts, when its identity and its
    /// directories are known: the call names its prompt, and runs neither in
    /// isolation nor in a relative directory.
    pub fn read(view: &View<'_>) -> Option<Self> {
        if !view.is_subagent() {
            return None;
        }
        let tool = view.tool.as_ref()?;
        let input = tool.raw_input?.as_object()?;
        let prompt = input.get("prompt")?.as_str()?;
        if input
            .get("isolation")
            .is_some_and(|isolation| !isolation.is_null() && isolation != "")
        {
            return None;
        }
        let cwd = match input.get("cwd") {
            None | Some(Value::Null) => None,
            Some(Value::String(dir)) if Path::new(dir).is_absolute() => Some(dir.clone()),
            Some(_) => return None,
        };
        Some(Self {
            source: view.source().to_string(),
            title: tool.title.map(str::to_string),
            role: input
                .get("subagent_type")
                .and_then(Value::as_str)
                .filter(|role| !role.is_empty())
                .map(str::to_string),
            cwd,
            prompt: prompt.to_string(),
            background: input.get("run_in_background") == Some(&Value::Bool(true)),
            ended: None,
            round: None,
        })
    }

    pub fn is_background(&self) -> bool {
        self.background
    }

    /// What the launch's status says of its child. A call that only started
    /// the child in the background says nothing of how it ends.
    pub fn end_of(
        &mut self,
        status: ToolCallStatus,
        content: Option<&[ToolCallContent]>,
    ) -> Option<End> {
        if content.is_some_and(started_in_background) {
            self.background = true;
        }
        match status {
            ToolCallStatus::Completed if self.background => None,
            ToolCallStatus::Completed => Some(End::Ended(StopReason::EndTurn)),
            ToolCallStatus::Failed => Some(End::Ended(StopReason::Error)),
            ToolCallStatus::Cancelled => Some(End::Ended(StopReason::Cancelled)),
            ToolCallStatus::Pending | ToolCallStatus::InProgress => {
                self.ended.is_some().then_some(End::Reopened)
            }
        }
    }

    pub fn announcement(&self, child: &str, state: Option<SessionState>) -> SessionUpdate {
        SessionUpdate::SubagentUpdate(SubagentUpdate {
            session_id: child.to_string(),
            title: self.title.clone().map(Some),
            description: self.role.clone().map(Some),
            capabilities: None,
            state: state.map(Some),
            cwd: self.cwd.clone().map(Some),
            meta: None,
        })
    }

    /// The prompt the parent started the child with, as the message the child
    /// received from it. A launch that names no text sends none.
    pub fn prompt_message(&self, parent: &str, child: &str) -> Option<SessionUpdate> {
        (!self.prompt.is_empty()).then(|| {
            SessionUpdate::SessionMessage(SessionMessage {
                message_id: format!("prompt:{}", self.source),
                sender_session_id: Some(Some(parent.to_string())),
                recipient_session_id: Some(Some(child.to_string())),
                content: Some(Some(vec![ContentBlock::Text {
                    text: self.prompt.clone(),
                    meta: None,
                }])),
                meta: Some(Some(merge_namespace(
                    None,
                    json!({ ITEM_CREATED_META_KEY: true }),
                ))),
            })
        })
    }
}

pub(super) fn idle(reason: StopReason) -> SessionState {
    SessionState::Idle(IdleStateUpdate {
        stop_reason: Some(reason),
        ..IdleStateUpdate::default()
    })
}

pub(super) fn reason_of(status: CompletionStatus) -> StopReason {
    match status {
        CompletionStatus::Completed => StopReason::EndTurn,
        CompletionStatus::Failed => StopReason::Error,
        CompletionStatus::Stopped => StopReason::Cancelled,
    }
}

fn started_in_background(content: &[ToolCallContent]) -> bool {
    content.iter().any(|item| {
        matches!(item, ToolCallContent::Content { content: ContentBlock::Text { text, .. } } if agent_launched(text))
    })
}
