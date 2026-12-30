use super::{ChatStatus, DisplayStatus, ProcessState, TodoItem};
use crate::{
    adapter::{DetectedPr, EffortLevel},
    background_task::BackgroundActivity,
    context::SessionMention,
    orchestration::ChatOrchestration,
    session_move::MovedTo,
    settings::{ExecutionMode, PermissionMode},
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub id: String,
    pub adapter_id: String,
    pub project_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(rename = "claudeSessionId")]
    pub vendor_session_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_file_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub permission_mode: Option<ExecutionMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effective_permission_mode: Option<PermissionMode>,
    /// The effort the live session's next turn runs at; null when Mainframe does not know it.
    #[serde(
        default,
        deserialize_with = "crate::serde_util::double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub session_effort: Option<Option<EffortLevel>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan_mode: Option<bool>,
    pub status: ChatStatus,
    pub created_at: String,
    pub updated_at: String,
    pub total_cost: f64,
    pub total_tokens_input: i64,
    pub total_tokens_output: i64,
    pub last_context_tokens_input: i64,
    /// Last CLI-reported context usage (`get_context_usage`): tokens in window /
    /// usable window size. Authoritative pair for the meter when no live report
    /// is in memory.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_context_total_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_context_max_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_files: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mentions: Option<Vec<SessionMention>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub modified_files: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worktree_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bound_project_path: Option<String>,
    /// Additional linked folders on this worker the session reads alongside
    /// `bound_project_path`; fixed at creation.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_folders: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_branch: Option<String>,
    #[serde(
        default,
        deserialize_with = "crate::serde_util::double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub process_state: Option<Option<ProcessState>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_status: Option<DisplayStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waiting_reason: Option<String>,
    /// What the open request asks, as written and up to 4,000 characters. Derived on every
    /// read, never a stored column.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waiting_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requires_full_review: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failed_at: Option<String>,
    /// Why the last run failed: the headline of the chat's error row, without raw output or secrets.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failure_reason: Option<String>,
    /// What cut the last run off, while the chat waits to go on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stopped_by: Option<crate::stopped::StoppedBy>,
    /// What went on without the person's answer since they last wrote.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub decided_alone: Vec<crate::unattended::DecidedAlone>,
    /// When each open question goes on without an answer (epoch ms), by request id.
    /// Derived on every read, never a stored column.
    #[serde(default, skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub question_clocks: std::collections::BTreeMap<String, i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_answer: Option<String>,
    /// One sentence on what came out of the last run, written when it ended unseen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome: Option<String>,
    /// When the session was brought in from the terminal: what is older was said there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imported_at: Option<String>,
    /// When the person last wrote in it or in its side chat, on any device.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_written_at: Option<String>,
    /// When the last run ended or failed, until the person sees it on any device.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unread_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_running: Option<bool>,
    /// Live background work (agents/bash/workflows) — derived per response, never
    /// persisted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background_activity: Option<BackgroundActivity>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub worktree_missing: Option<bool>,
    /// Derived per response over the chat's effective working directory
    /// (`worktree_path` when set, otherwise the bound or current project path); generalizes
    /// `worktree_missing`, never persisted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub directory_missing: Option<bool>,
    /// The absent directory. Set only when `directory_missing` is true.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub missing_directory_path: Option<String>,
    /// `input_folders` absent on this worker, derived per response.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub missing_input_folders: Option<Vec<String>>,
    /// True when the CLI's transcript file for this session was deleted from disk
    /// (persisted flag).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub transcript_missing: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub todos: Option<Vec<TodoItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pinned: Option<bool>,
    /// Per-chat tuning override. Flattened here, between `pinned` and
    /// `detected_prs`, so `effort`/`fast`/`ultracode`/`adaptiveThinking` keep
    /// their historical position in the serialized object.
    #[serde(flatten)]
    pub tuning: crate::chat::SessionTuning,
    /// PRs detected in the session's tool_results.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detected_prs: Option<Vec<DetectedPr>>,
    /// User-source tags applied to this chat (synthetic chips excluded).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    /// Set when an automation run's `ask_agent` step created this chat; hides it from the default sessions list.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub automation_run_id: Option<String>,
    /// Fixed at creation. A temporary chat is left out of default listings,
    /// refuses pin/tag/archive/unarchive, and is removed only by an explicit
    /// discard or by removing its project.
    #[serde(default)]
    pub temporary: bool,
    /// Derived on read as `project_id == NO_PROJECT_ID`; never a stored column.
    #[serde(default)]
    pub no_project: bool,
    /// ISO time of the chat's latest vendor-context loss (its stored provider
    /// session was started with no persistence and can no longer be resumed).
    /// Drives the "earlier context was not preserved" notice.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_lost_at: Option<String>,
    /// Whether the stored provider session (`vendor_session_id`) was started
    /// with the adapter's no-persistence mechanism, so it is never a resume
    /// target. Daemon-internal — deliberately absent from the wire `Chat`.
    #[serde(skip)]
    pub vendor_session_ephemeral: bool,
    /// A non-project chat's directory, stored at create as
    /// `<data_dir>/scratch/<chatId>`; a side chat stores its parent's, and a
    /// chat an agent launched beside its own stores that chat's. Clients name
    /// it as the `cwd` of `session/resume`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scratch_path: Option<String>,
    /// The chat this one was forked from, or `null` for a chat with no parent.
    /// Deliberately generic — never fork-specific in name or
    /// semantics, since side chats reuse it as "temporary and has a
    /// parent". Survives archive/unarchive; never cascades from the parent.
    #[serde(
        default,
        deserialize_with = "crate::serde_util::double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub parent_chat_id: Option<Option<String>>,
    /// The task it was started for (`task_key`). Several chats may share one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_key: Option<String>,
    /// When a message of this chat first started that task.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_started_at: Option<String>,
    /// Id of this chat's side chat, derived on every read by a
    /// correlated subquery — never a stored column. `None` when this chat has
    /// no side chat, or when this chat is itself a side chat (side chats never
    /// have side chats).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side_chat_id: Option<String>,
    /// What a Computer Use panel for this chat asks the person on the Mac's
    /// screen. Derived on every read, never a stored column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub computer_waiting: Option<crate::computer::ComputerQuestion>,
    /// Whether this chat's side chat has a pending permission or question, a
    /// Computer Use panel included.
    /// Derived alongside `side_chat_id`; set only when `side_chat_id` is
    /// `Some`. Never a stored column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side_chat_waiting: Option<bool>,
    /// Whether this chat's side chat works, a background task or delegated work included.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side_chat_running: Option<bool>,
    /// The side chat's own `updated_at`, for `IdleArchiveRequest::side_chat`.
    /// Set only when `side_chat_id` is `Some`. Never a stored column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side_chat_updated_at: Option<String>,
    /// The side chat's own `unread_at`. Never a stored column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side_chat_unread_at: Option<String>,
    /// The chat carries on elsewhere and this original takes no more input.
    /// Derived on every read from the committed move, never a stored column.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moved: Option<MovedTo>,
    /// Agent provenance and delegated-task state (orchestration MCP server).
    #[serde(flatten)]
    pub orchestration: ChatOrchestration,
}

impl Chat {
    pub fn directory_override(&self) -> Option<&str> {
        self.worktree_path
            .as_deref()
            .or(self.scratch_path.as_deref())
            .or(self.bound_project_path.as_deref())
    }

    /// An agent runs this chat as a task of its parent. A fork or side chat has a parent but no creator.
    pub fn is_delegated(&self) -> bool {
        let parent = self.parent_chat_id.as_ref().and_then(Option::as_ref);
        parent.is_some() && parent == self.orchestration.created_by_chat_id.as_ref()
    }
}
