//! What [`FakePort`](crate::test_port::FakePort) holds and records.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::ChatMessage;
use mainframe_types::model_choice::CliDefaults;

use crate::errors::{ErrorCode, PortError, ToolError};
use crate::ports::{
    AdapterView, BoxFuture, ChatView, LaunchDefaults, LaunchRequest, LaunchWorkspace,
};
use crate::test_port_steer::FakeSteering;
use crate::test_support::model;

#[derive(Default)]
pub struct FakeState {
    pub chats: HashMap<String, ChatView>,
    pub messages: HashMap<String, Vec<ChatMessage>>,
    pub adapters: Vec<AdapterView>,
    pub defaults: HashMap<String, LaunchDefaults>,
    pub projects: HashSet<String>,
    pub sent: Vec<(String, String)>,
    pub steer_fails: bool,
    pub steer_attempts: usize,
    /// Every accepted steer, as `(chat, text)`.
    pub steered: Vec<(String, String)>,
    /// Receipts and transcripts for task-result steers.
    pub steering: FakeSteering,
    pub interrupted: Vec<String>,
    pub ignore_interrupt: bool,
    pub launched: Vec<LaunchRequest>,
    pub send_marks_working: bool,
    pub cli_reads: usize,
    /// What each adapter's CLI runs at; `None` fails the read.
    pub cli: HashMap<String, Option<CliDefaults>>,
    /// The model each adapter's CLI runs; an adapter without one cannot tell.
    pub cli_models: HashMap<String, String>,
    /// What a `send` makes its chat's session report as applied.
    pub send_runs_at: Option<Option<EffortLevel>>,
    /// `send` fails for these chats (their CLI does not start).
    pub send_fails: HashSet<String>,
    /// Every failed `send`.
    pub failed_sends: usize,
    /// Every retired chat, and whether its worktree went with it.
    pub retired: Vec<(String, bool)>,
    /// `chat` fails while set, as on a locked or broken database.
    pub chat_reads_fail: bool,
    /// Every `chat_changed` call, in order.
    pub changed: Vec<String>,
    /// `chat_changed` also emits `chat.updated`, as the daemon does.
    pub announce_changes: bool,
    /// Called synchronously right after `launch_chat` creates the chat, and
    /// before it returns. Lets a test land a state change (a Stop) exactly
    /// between "the child exists" and "the task is inserted" deterministically:
    /// `FakePort`'s other async methods complete without yielding, so there
    /// is no real race to win there otherwise.
    pub after_launch: Option<Arc<dyn Fn() + Send + Sync>>,
    /// Called at the start of every `interrupt`.
    pub before_interrupt: Option<Arc<dyn Fn() + Send + Sync>>,
    /// Where `send_task_result` marks tasks `queued`, as the parent's queue does.
    pub queued_tasks: Option<crate::test_tasks::FakeTasks>,
    /// `(chat, task)` results still unsent in a parent's queue, so withdrawable.
    pub unsent_results: Vec<(String, String)>,
    /// Awaited at the start of every `send`.
    pub before_send: Option<Arc<dyn Fn() -> BoxFuture<'static, ()> + Send + Sync>>,
}

impl FakeState {
    /// Takes `(chat, task)` out of `unsent_results`; `true` when it was there.
    pub fn withdraw(&mut self, chat_id: &str, task_id: &str) -> bool {
        let held = self.unsent_results.len();
        self.unsent_results
            .retain(|(chat, task)| (chat.as_str(), task.as_str()) != (chat_id, task_id));
        self.unsent_results.len() < held
    }

    pub fn interrupt(
        &mut self,
        chat_id: &str,
    ) -> Result<mainframe_types::adapter::InterruptOutcome, crate::errors::PortError> {
        self.interrupted.push(chat_id.into());
        match self.chats.get_mut(chat_id) {
            Some(chat) if !self.ignore_interrupt => {
                chat.working = false;
                Ok(mainframe_types::adapter::InterruptOutcome::Stopped)
            }
            _ => Err(crate::errors::PortError::Internal(
                "Turn termination was not confirmed".into(),
            )),
        }
    }

    /// What the parent's chat queue records when it takes `results`.
    pub fn mark_queued(&self, results: &[mainframe_types::orchestration::QueuedTaskResult]) {
        if let Some(tasks) = &self.queued_tasks {
            tasks.mark_queued(results);
        }
    }
}

/// Any existing worktree path but one containing `bad` passes.
pub(crate) fn check_workspace(workspace: &LaunchWorkspace) -> Result<(), PortError> {
    match workspace {
        LaunchWorkspace::ExistingWorktree { worktree_path } if worktree_path.contains("bad") => {
            Err(ToolError::new(ErrorCode::WorkspaceInvalid, "not a worktree").into())
        }
        _ => Ok(()),
    }
}

impl FakeState {
    pub fn read_cli(&mut self, adapter_id: &str) -> Option<CliDefaults> {
        self.cli_reads += 1;
        let cli = self.cli.get(adapter_id).cloned();
        cli.unwrap_or_else(|| Some(CliDefaults::default()))
    }

    /// Project `p` and one available adapter, `claude`.
    pub fn with_claude() -> Self {
        Self {
            adapters: vec![AdapterView {
                id: "claude".into(),
                name: "Claude".into(),
                installed: true,
                available: true,
                unavailable_reason: None,
                models: vec![model("default", &[EffortLevel::Low, EffortLevel::High])],
                steer: true,
                auto_mode: true,
            }],
            projects: HashSet::from(["p".to_string()]),
            send_marks_working: true,
            ..Self::default()
        }
    }
}
