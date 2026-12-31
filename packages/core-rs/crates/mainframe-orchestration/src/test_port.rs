//! In-memory `OrchestrationPort` for the tool tests.

use std::sync::{Arc, Mutex};

use mainframe_types::chat::ChatMessage;
use mainframe_types::events::DaemonEvent;
use mainframe_types::model_choice::CliDefaults;
use mainframe_types::orchestration::QueuedTaskResult;
use mainframe_types::sync::LockExt as _;
use tokio::sync::broadcast;

use crate::errors::PortError;
use crate::ports::{
    AdapterView, BoxFuture, ChatView, LaunchDefaults, LaunchRequest, LaunchWorkspace,
    OrchestrationPort, SteerOutcome, SteerReceipt,
};
pub use crate::test_port_state::FakeState;
use crate::test_port_state::check_workspace;
pub use crate::test_port_steer::FakeSteer;
use crate::test_support::{chat_view, wire_chat};

#[derive(Clone)]
pub struct FakePort {
    pub state: Arc<Mutex<FakeState>>,
    tx: broadcast::Sender<DaemonEvent>,
}

impl FakePort {
    pub fn new() -> Self {
        let (tx, _) = broadcast::channel(64);
        Self {
            state: Arc::new(Mutex::new(FakeState::with_claude())),
            tx,
        }
    }

    pub fn lock(&self) -> std::sync::MutexGuard<'_, FakeState> {
        self.state.lock_recover()
    }

    /// Inserts a default chat and returns a copy to tweak and `put` back.
    pub(crate) fn add_chat(&self, id: &str) -> ChatView {
        let chat = chat_view(id);
        self.lock().chats.insert(id.into(), chat.clone());
        chat
    }

    pub fn put(&self, chat: ChatView) {
        self.lock().chats.insert(chat.id.clone(), chat);
    }

    /// Simulates a discard: the row is gone before `ChatEnded` is emitted
    /// (`chat_manager/discard.rs::discard_chat`).
    pub fn remove(&self, id: &str) {
        self.lock().chats.remove(id);
    }

    pub fn update(&self, id: &str, f: impl FnOnce(&mut ChatView)) {
        if let Some(chat) = self.lock().chats.get_mut(id) {
            f(chat);
        }
    }

    /// How many event streams are open.
    pub fn subscribers(&self) -> usize {
        self.tx.receiver_count()
    }

    /// Emits a `chat.updated` so waiters and the flush loop re-read.
    pub fn touch(&self, id: &str) {
        let _ = self.tx.send(DaemonEvent::ChatUpdated {
            chat: wire_chat(id),
            reason: None,
        });
    }
}

impl OrchestrationPort for FakePort {
    fn chat<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<Option<ChatView>, PortError>> {
        Box::pin(async move {
            let mut state = self.lock();
            if state.chat_reads_fail {
                return Err(PortError::Internal("database is locked".into()));
            }
            let chat = state.chats.get(chat_id).cloned();
            let hook = state.after_next_chat_read.take();
            drop(state);
            if let Some(hook) = hook {
                hook();
            }
            Ok(chat)
        })
    }

    fn list_chats<'a>(
        &'a self,
        project_id: &'a str,
        _archived: bool,
    ) -> BoxFuture<'a, Result<Vec<ChatView>, PortError>> {
        Box::pin(async move {
            let mut chats: Vec<_> = self.lock().chats.values().cloned().collect();
            chats.retain(|c| c.project_id == project_id);
            Ok(chats)
        })
    }

    fn project_exists<'a>(&'a self, project_id: &'a str) -> BoxFuture<'a, bool> {
        Box::pin(async move { self.lock().projects.contains(project_id) })
    }

    fn messages<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Vec<ChatMessage>> {
        let messages = self.lock().messages.get(chat_id).cloned();
        Box::pin(std::future::ready(messages.unwrap_or_default()))
    }

    fn adapters(&self) -> BoxFuture<'_, Vec<AdapterView>> {
        Box::pin(async move { self.lock().adapters.clone() })
    }

    fn launch_defaults<'a>(&'a self, adapter_id: &'a str) -> BoxFuture<'a, LaunchDefaults> {
        let defaults = self.lock().defaults.get(adapter_id).cloned();
        Box::pin(std::future::ready(defaults.unwrap_or_default()))
    }

    fn cli_defaults<'a>(
        &'a self,
        adapter_id: &'a str,
        project_id: &'a str,
        workspace: &'a LaunchWorkspace,
    ) -> BoxFuture<'a, Result<Option<CliDefaults>, PortError>> {
        Box::pin(async move {
            check_workspace(project_id, workspace)?;
            Ok(self.lock().read_cli(adapter_id))
        })
    }

    fn configured_model<'a>(
        &'a self,
        adapter_id: &'a str,
        project_id: &'a str,
        workspace: &'a LaunchWorkspace,
    ) -> BoxFuture<'a, Result<Option<String>, PortError>> {
        Box::pin(async move {
            check_workspace(project_id, workspace)?;
            Ok(self.lock().cli_models.get(adapter_id).cloned())
        })
    }

    fn launch_chat(&self, request: LaunchRequest) -> BoxFuture<'_, Result<ChatView, PortError>> {
        Box::pin(async move {
            check_workspace(&request.project_id, &request.workspace)?;
            // A deliberate scheduling point: on a cooperative (even
            // single-threaded) executor, concurrent `delegate_task` calls
            // that raced past their own checks before either reached this
            // point would now interleave here, widening the check-then-
            // insert race a correct caller must close with its own lock.
            tokio::task::yield_now().await;
            let mut state = self.lock();
            let chat = state.launch(request);
            let hook = state.after_launch.clone();
            drop(state);
            if let Some(hook) = hook {
                hook();
            }
            Ok(chat)
        })
    }

    fn awaits_setup(&self, _: &str) -> Option<BoxFuture<'static, ()>> {
        self.lock().awaits_setup()
    }

    fn send<'a>(&'a self, chat_id: &'a str, text: &'a str) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(async move {
            let hook = self.lock().before_send.clone();
            if let Some(hook) = hook {
                hook().await;
            }
            let mut state = self.lock();
            if state.send_fails.contains(chat_id) {
                state.failed_sends += 1;
                let internal = || PortError::Internal("spawn failed".into());
                return Err(state
                    .send_refusal
                    .clone()
                    .map_or_else(internal, PortError::Public));
            }
            state.sent.push((chat_id.into(), text.into()));
            let (working, effort) = (state.send_marks_working, state.send_runs_at);
            if let Some(chat) = state.chats.get_mut(chat_id) {
                chat.working |= working;
                chat.effort = effort;
            }
            Ok(())
        })
    }

    fn retire_chat<'a>(&'a self, chat_id: &'a str, delete_worktree: bool) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            let retired = (chat_id.to_string(), delete_worktree);
            self.lock().retired.push(retired);
        })
    }

    fn send_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
        _title: &'a str,
        results: &'a [QueuedTaskResult],
    ) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(async move {
            self.send(chat_id, text).await?;
            self.lock().mark_queued(results);
            Ok(())
        })
    }

    fn withdraw_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        task_id: &'a str,
        wanted: &'a (dyn Fn() -> bool + Send + Sync),
    ) -> BoxFuture<'a, Option<String>> {
        Box::pin(self.withdraw_gated(chat_id, task_id, wanted))
    }

    fn steer<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
    ) -> BoxFuture<'a, Result<bool, PortError>> {
        Box::pin(std::future::ready(self.lock().steer(chat_id, text)))
    }

    fn steer_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
        input_id: &'a str,
    ) -> BoxFuture<'a, SteerOutcome> {
        Box::pin(async move {
            match self.steer(chat_id, text).await {
                Ok(_) => self.lock().steering.accept(input_id),
                Err(_) => SteerOutcome::Refused,
            }
        })
    }

    fn steer_receipt(&self, _chat_id: &str, input_id: &str) -> SteerReceipt {
        self.lock().steering.receipt(input_id)
    }

    fn provider_received<'a>(
        &'a self,
        _chat_id: &'a str,
        input_id: &'a str,
        matches: &'a mut (dyn FnMut(&str) -> bool + Send),
    ) -> BoxFuture<'a, Result<bool, PortError>> {
        Box::pin(async move { self.lock().steering.received(input_id, matches) })
    }

    fn interrupt<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<mainframe_types::adapter::InterruptOutcome, PortError>> {
        Box::pin(async move {
            let hook = self.lock().before_interrupt.clone();
            if let Some(hook) = hook {
                hook();
            }
            self.lock().interrupt(chat_id)
        })
    }

    fn subscribe(&self) -> broadcast::Receiver<DaemonEvent> {
        self.tx.subscribe()
    }

    fn notice(&self, chat_id: &str, text: &str) {
        self.lock().notices.push((chat_id.into(), text.into()));
    }

    fn session_name(&self, chat_id: &str) -> String {
        self.lock().session_name(chat_id)
    }

    fn emit(&self, event: DaemonEvent) {
        let _ = self.tx.send(event);
    }

    fn chat_changed(&self, chat_id: &str) {
        let mut state = self.lock();
        state.changed.push(chat_id.to_string());
        if state.announce_changes {
            drop(state);
            self.touch(chat_id);
        }
    }
}
