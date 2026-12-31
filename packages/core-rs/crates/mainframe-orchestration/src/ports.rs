//! The seams this crate reaches the rest of the daemon through. The server
//! implements them in `src/orchestration_deps/`; tests use in-memory fakes.

use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::{ChatMessage, ChatStatus};
use mainframe_types::events::DaemonEvent;
use mainframe_types::model_choice::CliDefaults;
use mainframe_types::orchestration::{DelegatedTask, QueuedTaskResult};
use mainframe_types::settings::ExecutionMode;
use tokio::sync::broadcast;

use crate::errors::PortError;
use crate::policy::Privileges;

mod catalog;
mod credentials;
mod drafts;
mod handoffs;
mod launch;
mod move_requests;
mod previews;
mod session_files;

pub use catalog::{AdapterView, LaunchDefaults};
pub(crate) use credentials::NoCredentials;
pub use credentials::{
    Approval, CredentialAnswer, CredentialAuth, CredentialCall, CredentialUse, Sent,
    UsableCredential,
};
pub use drafts::{
    CapturedDraft, DraftCapture, DraftCaptureRequest, DraftFileView, DraftRevisionRequest,
    DraftView,
};
pub(crate) use handoffs::NoHandoffs;
pub use handoffs::{HandoffProposals, HandoffRequest, ProposedHandoff};
pub use launch::{ChatFolders, LaunchRequest, LaunchWorkspace};
pub use mainframe_types::BoxFuture;
pub(crate) use move_requests::NoMoveRequests;
pub use move_requests::{BotKind, MoveRequests};
pub use previews::{PreviewPublish, PreviewStore};
pub(crate) use session_files::NoSessionFiles;
pub use session_files::{PictureRequest, SessionFiles};

/// A pending permission or question gate, as `chat_wait` reports it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingPermissionView {
    pub tool_name: String,
    pub summary: String,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ProjectView {
    pub id: String,
    pub name: String,
}

/// The adapter-neutral facts the tools need about one chat.
#[derive(Debug, Clone, PartialEq)]
pub struct ChatView {
    pub id: String,
    pub project_id: String,
    pub title: Option<String>,
    pub adapter_id: String,
    pub model: Option<String>,
    /// `SessionEffort::applied` of the live session; `None` without one.
    pub effort: Option<Option<EffortLevel>>,
    pub permission_mode: ExecutionMode,
    pub plan_mode: bool,
    pub status: ChatStatus,
    /// The CLI is mid-turn, or holds CLI-queued prompts.
    pub working: bool,
    /// Work outlives the CLI's turn: a background command, a sub-agent, or
    /// provider work (a live Codex terminal) the adapter still reports.
    pub background_work: bool,
    pub queued_only: bool,
    /// A program's key the person has not given yet, or not told the agent of.
    pub awaits_key: bool,
    /// An archive, a delete or a project removal is under way. It can still fail.
    pub closing: bool,
    /// The daemon stopped the CLI mid-turn, so an idle chat did not finish.
    pub cut_short: bool,
    pub pending_permission: Option<PendingPermissionView>,
    pub temporary: bool,
    /// Created by an automation run; such chats are not agent-addressable.
    pub automation: bool,
    /// An automation run's own chat, or a task delegated below it.
    pub in_automation_run: bool,
    pub parent_chat_id: Option<String>,
    pub created_by_chat_id: Option<String>,
    /// The delegated task this chat runs, when it is a delegated child.
    pub task_id: Option<String>,
    pub worktree_path: Option<String>,
    pub branch_name: Option<String>,
    pub scratch_path: Option<String>,
    /// `None` until the chat is bound to a folder of its project.
    pub folders: Option<ChatFolders>,
    pub created_at: String,
    pub updated_at: String,
}

impl ChatView {
    pub(crate) fn turn_running(&self) -> bool {
        self.working && !self.queued_only
    }

    #[must_use]
    pub(crate) fn privileges(&self) -> Privileges {
        Privileges {
            adapter_id: self.adapter_id.clone(),
            mode: self.permission_mode,
            plan: self.plan_mode,
        }
    }

    /// Side chats, temporary chats, and automation chats are the user's own
    /// scratch space; agents may not list, send to, or drive them.
    #[must_use]
    pub fn is_agent_addressable(&self) -> bool {
        !self.temporary && !self.automation
    }
}

/// Persistence for `delegated_tasks`. Only `awaited` and the reads by id or
/// delivery see started chats' reports (`reports.rs`). Every failure is internal: the tools
/// never expose storage errors to the model. A failed read is an error, never
/// "nothing there": read as empty it would finish a task that still has open
/// subtasks, lift the task limits, or start a retried task twice.
pub trait TaskStore: Send + Sync {
    fn insert(&self, task: DelegatedTask) -> BoxFuture<'_, Result<(), PortError>>;
    fn update(&self, task: DelegatedTask) -> BoxFuture<'_, Result<(), PortError>>;
    fn get<'a>(
        &'a self,
        task_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>>;
    fn by_child<'a>(
        &'a self,
        child_chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>>;
    fn by_request<'a>(
        &'a self,
        parent_chat_id: &'a str,
        client_request_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>>;
    /// The parent's tasks, newest first.
    fn by_parent<'a>(
        &'a self,
        parent_chat_id: &'a str,
        limit: u32,
    ) -> BoxFuture<'a, Result<Vec<DelegatedTask>, PortError>>;
    fn nonterminal(&self) -> BoxFuture<'_, Result<Vec<DelegatedTask>, PortError>>;
    /// The tasks and started chats' reports the parent still waits for, oldest
    /// first: unfinished, or finished and not yet with it.
    fn awaited<'a>(
        &'a self,
        parent_chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Vec<DelegatedTask>, PortError>>;
    fn owed(&self) -> BoxFuture<'_, Result<Vec<DelegatedTask>, PortError>>;
    /// Boot: marks every unfinished task interrupted (its CLI died with the
    /// previous daemon), and a started chat's report owed. Returns how many.
    fn interrupt_unfinished(&self) -> BoxFuture<'_, Result<usize, PortError>>;
    /// Records (or with `None` clears) the provider input a steer of these
    /// tasks' results went out as, before the steer is sent. Writing a
    /// delivery other than owed clears it too.
    fn set_steer_attempt<'a>(
        &'a self,
        task_ids: &'a [String],
        input_id: Option<&'a str>,
    ) -> BoxFuture<'a, Result<(), PortError>>;
    /// Every owed task's recorded steer input, as `(task_id, input_id)`.
    fn owed_steer_attempts(&self) -> BoxFuture<'_, Result<Vec<(String, String)>, PortError>>;
}

/// How a task result's steer reached the parent's provider.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SteerOutcome {
    /// The provider holds the input.
    Consumed,
    /// Written; the provider's receipt is still to come
    /// ([`OrchestrationPort::steer_receipt`]).
    AwaitingReceipt,
    /// Never delivered: the turn cannot take a steer.
    Refused,
    /// The write failed after it may have reached the provider.
    Unconfirmed,
}

/// Where the provider stands on a steer left awaiting its receipt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SteerReceipt {
    Consumed,
    Pending,
    /// Gone without a receipt (the provider exited, say): only its own
    /// transcript can tell whether it read the input first.
    Lost,
}

pub trait OrchestrationPort: Send + Sync {
    /// `None` only when the chat does not exist: a read that failed is an
    /// error, so a storage hiccup never reads as a deleted chat.
    fn chat<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<Option<ChatView>, PortError>>;
    fn list_chats<'a>(
        &'a self,
        project_id: &'a str,
        include_archived: bool,
    ) -> BoxFuture<'a, Result<Vec<ChatView>, PortError>>;
    fn project_exists<'a>(&'a self, project_id: &'a str) -> BoxFuture<'a, bool>;
    fn projects(&self) -> BoxFuture<'_, Result<Vec<ProjectView>, PortError>>;
    /// The chat's cached transcript. May load history from disk; never spawns
    /// the chat's CLI.
    fn messages<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Vec<ChatMessage>>;
    fn adapters(&self) -> BoxFuture<'_, Vec<AdapterView>>;
    fn launch_defaults<'a>(&'a self, adapter_id: &'a str) -> BoxFuture<'a, LaunchDefaults>;
    /// What the adapter's CLI runs at in `workspace`, which is validated first;
    /// `None` when it cannot tell. A new worktree reads as the folder it branches from.
    fn cli_defaults<'a>(
        &'a self,
        adapter_id: &'a str,
        project_id: &'a str,
        workspace: &'a LaunchWorkspace,
    ) -> BoxFuture<'a, Result<Option<CliDefaults>, PortError>>;
    /// The concrete model the adapter's CLI runs in `workspace`, under the same rules.
    fn configured_model<'a>(
        &'a self,
        adapter_id: &'a str,
        project_id: &'a str,
        workspace: &'a LaunchWorkspace,
    ) -> BoxFuture<'a, Result<Option<String>, PortError>>;
    /// Creates (and, for `NewWorktree`, provisions) a chat. Workspace problems
    /// come back as `PortError::Public(workspace_invalid)`.
    fn launch_chat(&self, request: LaunchRequest) -> BoxFuture<'_, Result<ChatView, PortError>>;
    /// Archives a chat `launch_chat` created but the launch could not finish
    /// with: the caller never learns its id, so it must not stay behind, nor
    /// may a worktree made for it (`delete_worktree`).
    fn retire_chat<'a>(&'a self, chat_id: &'a str, delete_worktree: bool) -> BoxFuture<'a, ()>;
    /// Resolves once `chat_id`'s new worktree is set up; `None` when no send waits for that.
    fn awaits_setup(&self, chat_id: &str) -> Option<BoxFuture<'static, ()>>;
    /// An ordinary send: resumes an offloaded chat, starts a turn when idle.
    fn send<'a>(&'a self, chat_id: &'a str, text: &'a str) -> BoxFuture<'a, Result<(), PortError>>;
    /// Queues a result for the next turn boundary, marking its owed tasks `queued`.
    fn send_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
        title: &'a str,
        results: &'a [QueuedTaskResult],
    ) -> BoxFuture<'a, Result<(), PortError>>;
    /// Takes `task_id`'s result out of `chat_id`'s queue unless it went out or
    /// `wanted` turned false; returns when the task was recorded `acknowledged`
    /// in the same write.
    fn withdraw_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        task_id: &'a str,
        wanted: &'a (dyn Fn() -> bool + Send + Sync),
    ) -> BoxFuture<'a, Option<String>>;

    /// Steers task results into `chat_id`'s running turn as the provider
    /// input `input_id`, so its receipt can be matched later.
    fn steer_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
        input_id: &'a str,
    ) -> BoxFuture<'a, SteerOutcome>;

    /// The receipt of a steer that went out [`SteerOutcome::AwaitingReceipt`].
    /// Reports a settled receipt once.
    fn steer_receipt(&self, chat_id: &str, input_id: &str) -> SteerReceipt;

    /// Recover a lost steer receipt by input ID or complete batch text.
    fn provider_received<'a>(
        &'a self,
        chat_id: &'a str,
        input_id: &'a str,
        matches: &'a mut (dyn FnMut(&str) -> bool + Send),
    ) -> BoxFuture<'a, Result<bool, PortError>>;

    /// `true` when the message had to be queued.
    fn steer<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
    ) -> BoxFuture<'a, Result<bool, PortError>>;
    fn interrupt<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<mainframe_types::adapter::InterruptOutcome, PortError>>;
    /// The daemon event stream. Waiters subscribe before reading state so no
    /// transition between the read and the subscription is lost.
    fn subscribe(&self) -> broadcast::Receiver<DaemonEvent>;
    fn emit(&self, event: DaemonEvent);
    fn notice(&self, chat_id: &str, text: &str);
    /// What the person is told the chat is called. A bot's has its project in front.
    fn session_name(&self, chat_id: &str) -> String;
    /// `chat_id`'s derived orchestration state changed (its task, its
    /// children's tasks, or the messages held for it): refresh the chat and
    /// re-announce it with `chat.updated`.
    fn chat_changed(&self, chat_id: &str);
}
