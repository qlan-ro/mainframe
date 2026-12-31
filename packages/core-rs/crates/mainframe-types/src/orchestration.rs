//! Agent orchestration over MCP: the per-spawn credential an adapter injects
//! into its CLI, and the delegated-task records the `mainframe` MCP server
//! keeps (spec `docs/specs/2026-10-06-mcp-orchestration-server.md`).

use std::fmt;

use serde::{Deserialize, Serialize};

use crate::adapter::EffortLevel;

/// The env var both adapters put the raw bearer token in. Claude expands it
/// inside `--mcp-config` headers and Codex reads it through
/// `bearer_token_env_var`, so the token never lands in argv (which any local
/// user can read from `/proc/<pid>/cmdline`).
pub const MCP_TOKEN_ENV: &str = "MAINFRAME_MCP_TOKEN";

/// The MCP server key, so Claude names the tools `mcp__mainframe__<tool>`.
pub const MCP_SERVER_NAME: &str = "mainframe";

/// Per-call timeout handed to the CLI, above the server's 60-minute wait cap so
/// Mainframe's own timeout decides when a blocking call returns.
pub const MCP_CLIENT_TIMEOUT_MS: u64 = 3_900_000;

/// A raw bearer token. `Debug` and `Display` never print it, so a stray
/// `?options` in a log line cannot leak it.
#[derive(Clone, PartialEq, Eq)]
pub struct SecretToken(String);

impl SecretToken {
    #[must_use]
    pub fn new(raw: String) -> Self {
        Self(raw)
    }

    /// The raw value, for the one place that needs it: the child's environment.
    #[must_use]
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for SecretToken {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("***")
    }
}

/// What an adapter needs to give its CLI the orchestration tools: the
/// loopback endpoint, this spawn's credential, and the guidance on using them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OrchestrationMcpLaunch {
    pub url: String,
    pub token: SecretToken,
    /// Goes into the session's own system prompt; describes only the tools
    /// this chat has.
    pub system_prompt: String,
    /// The session gets these tools and none of the CLI's own.
    pub only_these_tools: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    Queued,
    Running,
    Waiting,
    Completed,
    Failed,
    Cancelled,
    Interrupted,
}

impl TaskStatus {
    #[must_use]
    pub fn is_terminal(self) -> bool {
        matches!(
            self,
            Self::Completed | Self::Failed | Self::Cancelled | Self::Interrupted
        )
    }

    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Queued => "queued",
            Self::Running => "running",
            Self::Waiting => "waiting",
            Self::Completed => "completed",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
            Self::Interrupted => "interrupted",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "queued" => Self::Queued,
            "running" => Self::Running,
            "waiting" => Self::Waiting,
            "completed" => Self::Completed,
            "failed" => Self::Failed,
            "cancelled" => Self::Cancelled,
            "interrupted" => Self::Interrupted,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskWorkState {
    Working,
    WaitingForChildren,
    ResultAvailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskRole {
    Implementation,
    Research,
    Review,
    Design,
    Test,
    General,
    /// Drives one Mac app for its parent. Only `computer_run` starts one.
    Computer,
    /// Not a task: an ordinary chat that owes the chat that started it a report. Never sent to clients.
    Session,
}

impl TaskRole {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Implementation => "implementation",
            Self::Research => "research",
            Self::Review => "review",
            Self::Design => "design",
            Self::Test => "test",
            Self::General => "general",
            Self::Computer => "computer",
            Self::Session => "session",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "implementation" => Self::Implementation,
            "research" => Self::Research,
            "review" => Self::Review,
            "design" => Self::Design,
            "test" => Self::Test,
            "general" => Self::General,
            "computer" => Self::Computer,
            "session" => Self::Session,
            _ => return None,
        })
    }
}

/// Where the parent's completion delivery stands. `Owed` survives a restart;
/// `Queued` waits in the parent's chat queue for its provider to take it;
/// `Acknowledged` means the parent already read the result through a tool.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskDelivery {
    Pending,
    Owed,
    Queued,
    Delivered,
    Acknowledged,
    Dropped,
}

impl TaskDelivery {
    #[must_use]
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Owed => "owed",
            Self::Queued => "queued",
            Self::Delivered => "delivered",
            Self::Acknowledged => "acknowledged",
            Self::Dropped => "dropped",
        }
    }

    #[must_use]
    pub fn parse(raw: &str) -> Option<Self> {
        Some(match raw {
            "pending" => Self::Pending,
            "owed" => Self::Owed,
            "queued" => Self::Queued,
            "delivered" => Self::Delivered,
            "acknowledged" => Self::Acknowledged,
            "dropped" => Self::Dropped,
            _ => return None,
        })
    }
}

/// One `delegated_tasks` row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DelegatedTask {
    pub id: String,
    pub parent_chat_id: String,
    pub child_chat_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_request_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub role: TaskRole,
    pub status: TaskStatus,
    pub depth: u32,
    /// The reasoning effort the child was last told to run at, when known.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<EffortLevel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cancel_reason: Option<String>,
    pub delivery: TaskDelivery,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
}

/// A delegated child's task, derived on read from its `delegated_tasks` row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatDelegation {
    pub task_id: String,
    pub role: TaskRole,
    pub status: TaskStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed_at: Option<String>,
}

#[path = "orchestration_outbox.rs"]
mod outbox;
pub use outbox::{AgentOutboxEntry, OutboxDelivery, QueuedTaskResult};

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
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secret_token_debug_never_prints_the_value() {
        let launch = OrchestrationMcpLaunch {
            url: "http://127.0.0.1:1/mcp".into(),
            token: SecretToken::new("raw-secret".into()),
            system_prompt: String::new(),
            only_these_tools: false,
        };
        let printed = format!("{launch:?}");
        assert!(!printed.contains("raw-secret"));
        assert!(printed.contains("***"));
    }

    #[test]
    fn status_round_trips_and_classifies_terminal() {
        for status in [
            TaskStatus::Queued,
            TaskStatus::Running,
            TaskStatus::Waiting,
            TaskStatus::Completed,
            TaskStatus::Failed,
            TaskStatus::Cancelled,
            TaskStatus::Interrupted,
        ] {
            assert_eq!(TaskStatus::parse(status.as_str()), Some(status));
        }
        assert!(!TaskStatus::Waiting.is_terminal());
        assert!(TaskStatus::Interrupted.is_terminal());
    }
}
