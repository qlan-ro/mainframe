//! What a chat row tells of the agents around it.
use super::{AgentOutboxEntry, ChatDelegation};
use serde::{Deserialize, Serialize};

/// Agent provenance and delegation state on a `Chat`, flattened into its wire
/// shape. Only `created_by_chat_id` is stored; the rest is derived per read.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatOrchestration {
    /// The chat whose agent created this one (`chat_launch` or
    /// `delegate_task`). A delegated child also nests under it through
    /// `parent_chat_id`; a launched chat does not.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_by_chat_id: Option<String>,
    /// Set on a chat a project bot answers a consult in: the chat that asked,
    /// while it is still there in the same project.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asked_by_chat_id: Option<String>,
    /// Set on a delegated child: the task it runs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delegation: Option<ChatDelegation>,
    /// Set on a chat with unfinished delegated tasks or questions to bots: whether any of
    /// those children, or any unfinished task below them, waits on a permission or question
    /// gate. Same pattern as `side_chat_waiting`. It spans the whole subtree because a task
    /// chat has no sidebar row of its own: its gate shows on the chat that delegated it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delegated_waiting: Option<bool>,
    /// The user has something to decide here: a handoff this coordinator
    /// proposed, or a move the chat's agent suggested. Absent when nothing waits.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub decision_waiting: Option<bool>,
    /// Messages Mainframe holds for this chat, oldest first. Absent when
    /// none are held.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_outbox: Option<Vec<AgentOutboxEntry>>,
    /// Chats of this chat's unfinished delegated tasks and of every
    /// unfinished task below them, read with the row so `delegated_waiting`
    /// can follow live gates. Daemon-internal.
    #[serde(skip)]
    pub active_child_ids: Vec<String>,
    /// Chats bots answer this chat's questions in, and every unfinished task
    /// below those: their requests show here too. Daemon-internal.
    #[serde(skip)]
    pub asked_child_ids: Vec<String>,
    /// Direct running tasks keep the parent's sidebar status active after its turn ends.
    #[serde(skip)]
    pub has_running_delegated_task: bool,
    /// A finished task's result is still to be put in this chat's queue. Daemon-internal.
    #[serde(skip)]
    pub owed_result: bool,
    /// A chat this one started still owes it a report. Daemon-internal.
    #[serde(skip)]
    pub awaits_report: bool,
    /// This chat's own task or report is not over, or its result has not
    /// reached the chat that waits for it. Daemon-internal.
    #[serde(skip)]
    pub owes_result: bool,
}

/// Who opened a chat, through every chat in between. A person's own fork or side chat starts anew.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct OpenedBy {
    /// It is an automation run's chat, or a chat of the run opened it.
    pub automation: bool,
    /// It is a delegated task's chat, or a chat of the task opened it.
    pub task: bool,
    /// A bot answers another chat's question in it.
    pub question: bool,
}
