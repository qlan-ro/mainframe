//! What [`FakePort`](crate::test_port::FakePort) holds and records.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use mainframe_types::adapter::EffortLevel;
use mainframe_types::chat::{ChatMessage, NO_PROJECT_ID};
use mainframe_types::model_choice::CliDefaults;

use crate::errors::{ErrorCode, PortError, ToolError};
use crate::ports::{
    AdapterView, BotKind, BoxFuture, ChatView, LaunchDefaults, LaunchRequest, LaunchWorkspace,
    ProjectView,
};
use crate::test_port_steer::FakeSteering;
use crate::test_support::{chat_view, model};

#[derive(Default)]
pub struct FakeState {
    pub chats: HashMap<String, ChatView>,
    pub messages: HashMap<String, Vec<ChatMessage>>,
    pub adapters: Vec<AdapterView>,
    pub defaults: HashMap<String, LaunchDefaults>,
    pub projects: HashSet<String>,
    /// Which chats are bots' conversations.
    pub bots: HashMap<String, BotKind>,
    pub bot_reads_fail: bool,
    /// Chats the archive neither takes nor gives back, and why.
    pub kept: HashMap<String, String>,
    /// Held, GitHub answers about pull requests only once told to.
    pub github_answers: Option<Arc<tokio::sync::Notify>>,
    pub sent: Vec<(String, String)>,
    pub steer_fails: bool,
    pub steer_queues: bool,
    pub steer_attempts: usize,
    /// Every accepted steer, as `(chat, text)`.
    pub steered: Vec<(String, String)>,
    /// Receipts and transcripts for task-result steers.
    pub steering: FakeSteering,
    /// Every line shown to the person, as `(chat, text)`.
    pub notices: Vec<(String, String)>,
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
    /// The reason a failed `send` gives; without one it is an internal error.
    pub send_refusal: Option<ToolError>,
    /// Every failed `send`.
    pub failed_sends: usize,
    /// Every retired chat, and whether its worktree went with it.
    pub retired: Vec<(String, bool)>,
    /// `chat` fails while set, as on a locked or broken database.
    pub chat_reads_fail: bool,
    pub after_next_chat_read: Option<Box<dyn FnOnce() + Send>>,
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
    /// Whether every chat's new worktree is set up, when chats have one.
    pub setup: Option<tokio::sync::watch::Receiver<bool>>,
    /// Awaited at the start of every `send`.
    pub before_send: Option<Arc<dyn Fn() -> BoxFuture<'static, ()> + Send + Sync>>,
    /// Awaited at the start of every withdrawal, as the parent's queue lock is.
    pub before_withdraw: Option<Arc<dyn Fn() -> BoxFuture<'static, ()> + Send + Sync>>,
}

impl FakeState {
    pub(crate) fn session_name(&self, chat_id: &str) -> String {
        let title = self.chats[chat_id].title.clone().unwrap_or_default();
        let is_bot = self.bots.contains_key(chat_id);
        if is_bot {
            format!("northwind / {title}")
        } else {
            title
        }
    }

    pub(crate) fn project_views(&self) -> Vec<ProjectView> {
        let view = |id: &String| ProjectView {
            id: id.clone(),
            name: format!("Project {id}"),
        };
        self.projects.iter().map(view).collect()
    }

    pub(crate) fn chats_in(&self, project_id: &str) -> Vec<ChatView> {
        let chats = self.chats.values().filter(|c| c.project_id == project_id);
        chats.cloned().collect()
    }

    pub(crate) fn messages_of(&self, chat_id: &str) -> Vec<ChatMessage> {
        self.messages.get(chat_id).cloned().unwrap_or_default()
    }

    pub(crate) fn awaits_setup(&self) -> Option<BoxFuture<'static, ()>> {
        let mut setup = self.setup.clone()?;
        let waits = !*setup.borrow();
        waits.then(|| -> BoxFuture<'static, ()> {
            Box::pin(async move { drop(setup.wait_for(|done| *done).await) })
        })
    }

    pub(crate) fn launch(&mut self, request: LaunchRequest) -> ChatView {
        let id = format!("launched{}", self.launched.len() + 1);
        let mut chat = chat_view(&id);
        chat.project_id = request.project_id.clone();
        chat.adapter_id = request.adapter_id.clone();
        chat.model = request.model.clone();
        chat.permission_mode = request.permission_mode;
        chat.plan_mode = request.plan_mode;
        chat.title = request.title.clone();
        chat.created_by_chat_id = Some(request.created_by_chat_id.clone());
        chat.parent_chat_id = request.parent_chat_id.clone();
        self.chats.insert(id, chat.clone());
        self.launched.push(request);
        chat
    }

    /// Takes `(chat, task)` out of `unsent_results`; `true` when it was there.
    pub fn steer(&mut self, chat_id: &str, text: &str) -> Result<bool, PortError> {
        self.steer_attempts += 1;
        if self.steer_fails {
            return Err(PortError::Internal("steer refused".into()));
        }
        self.steered.push((chat_id.into(), text.into()));
        Ok(self.steer_queues)
    }

    /// The task is acknowledged with it, as the daemon's single write does.
    pub fn withdraw(&mut self, chat_id: &str, task_id: &str) -> bool {
        let held = self.unsent_results.len();
        self.unsent_results
            .retain(|(chat, task)| (chat.as_str(), task.as_str()) != (chat_id, task_id));
        let taken = self.unsent_results.len() < held;
        if taken && let Some(tasks) = &self.queued_tasks {
            tasks.acknowledge(task_id);
        }
        taken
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

impl crate::test_port::FakePort {
    /// Waits on [`FakeState::before_withdraw`], then asks `wanted`, as the
    /// daemon does once it holds the parent's queue.
    pub(crate) async fn withdraw_gated(
        &self,
        chat_id: &str,
        task_id: &str,
        wanted: &(dyn Fn() -> bool + Send + Sync),
    ) -> Option<String> {
        let gate = self.lock().before_withdraw.clone();
        if let Some(gate) = gate {
            gate().await;
        }
        let mut state = self.lock();
        (wanted() && state.withdraw(chat_id, task_id)).then(crate::tasks::now)
    }
}

/// Any existing worktree path but one containing `bad` passes.
pub(crate) fn check_workspace(
    project_id: &str,
    workspace: &LaunchWorkspace,
) -> Result<(), PortError> {
    let loose = matches!(
        workspace,
        LaunchWorkspace::ProjectRoot | LaunchWorkspace::SharedScratch { .. }
    );
    if project_id == NO_PROJECT_ID && !loose {
        return Err(ToolError::new(
            ErrorCode::WorkspaceInvalid,
            "A non-project chat has no worktree to use",
        )
        .into());
    }
    match workspace {
        LaunchWorkspace::ExistingWorktree { worktree_path, .. }
            if worktree_path.contains("bad") =>
        {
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
