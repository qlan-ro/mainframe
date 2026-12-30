//! `AgentPort` over the ChatManager seam: start a chat, watch the broadcast
//! for its terminal `chat.updated`, read the final assistant text.

use mainframe_types::sync::LockExt as _;
use std::collections::HashMap;
use std::sync::{Arc, Mutex as StdMutex};

use mainframe_automations::ports::{
    AgentHandle, AgentOutcome, AgentPort, AgentPortError, AgentRequest, AgentStartError,
};
use mainframe_chat::chat_manager::SendError;
use mainframe_types::BoxFuture;
use mainframe_types::events::{ChatUpdatedReason, DaemonEvent};
use tokio::sync::{Notify, broadcast};

use crate::ctx::GitFactory;
use crate::db::Db;

use super::chat_port::AgentChatPort;

const STOPPED_UNWATCHED: &str = "agent chat stopped while the daemon was not watching it (restart or event backlog); result unknown";

pub struct DaemonAgentPort {
    chats: Arc<dyn AgentChatPort>,
    broadcast: broadcast::Sender<DaemonEvent>,
    db: Db,
    git: GitFactory,
    /// Receivers subscribed BEFORE the prompt send, so a session that
    /// finishes instantly cannot slip between send and the watch call.
    pending: StdMutex<HashMap<String, broadcast::Receiver<DaemonEvent>>>,
    /// Corrections waiting for a restart to be called off, each with what ends its wait.
    waiting: StdMutex<HashMap<String, Arc<Notify>>>,
}

impl DaemonAgentPort {
    pub fn new(
        chats: Arc<dyn AgentChatPort>,
        broadcast: broadcast::Sender<DaemonEvent>,
        db: Db,
        git: GitFactory,
    ) -> Self {
        Self {
            chats,
            broadcast,
            db,
            git,
            pending: StdMutex::default(),
            waiting: StdMutex::default(),
        }
    }

    /// Subscribes BEFORE the send, so the terminal event cannot race the upcoming `watch()` call.
    fn expect_turn(&self, chat_id: &str) {
        let events = self.broadcast.subscribe();
        self.pending
            .lock_recover()
            .insert(chat_id.to_owned(), events);
        self.chats.set_step(chat_id, true);
    }

    async fn resolve_project_id(&self, requested: Option<&str>) -> Result<String, AgentPortError> {
        if let Some(id) = requested {
            return Ok(id.to_string());
        }
        let first = self
            .db
            .call(|d| Ok(d.projects.list()?.into_iter().next().map(|p| p.id)))
            .await
            .map_err(|err| AgentPortError(format!("project lookup failed: {err}")))?;
        first.ok_or_else(|| {
            AgentPortError(
                "ask_agent step requires a projectId — either set `projectId` on the step or \
                 ensure at least one project exists in the workspace"
                    .to_string(),
            )
        })
    }

    /// Step-provided base branch, else the project's current branch.
    async fn resolve_base_branch(
        &self,
        project_id: &str,
        requested: Option<&str>,
    ) -> Result<String, AgentPortError> {
        if let Some(base) = requested.filter(|s| !s.is_empty()) {
            return Ok(base.to_string());
        }
        let id = project_id.to_string();
        let path = self
            .db
            .call(move |d| Ok(d.projects.get(&id)?.map(|p| p.path)))
            .await
            .map_err(|err| AgentPortError(format!("project lookup failed: {err}")))?
            .ok_or_else(|| AgentPortError(format!("project not found: {project_id}")))?;
        self.git
            .for_project(path)
            .current_branch()
            .await
            .map_err(|err| AgentPortError(format!("cannot resolve a base branch: {err}")))
    }

    async fn wait_terminal(
        &self,
        chat_id: &str,
        mut rx: broadcast::Receiver<DaemonEvent>,
    ) -> Result<AgentOutcome, AgentPortError> {
        loop {
            match rx.recv().await {
                Ok(event) => {
                    if let Some(reason) = terminal_reason(&event, chat_id) {
                        return Ok(self.outcome(chat_id, reason).await);
                    }
                }
                Err(broadcast::error::RecvError::Lagged(missed)) => {
                    tracing::warn!(chat_id, missed, "agent watch lagged on the event bus");
                    if !self.chats.is_busy(chat_id) {
                        return self.settle_from_buffer(chat_id, &mut rx).await;
                    }
                }
                Err(broadcast::error::RecvError::Closed) => {
                    return Err(AgentPortError("daemon event stream closed".to_string()));
                }
            }
        }
    }

    /// The chat is not busy, so only a terminal frame already in the buffer can settle it.
    async fn settle_from_buffer(
        &self,
        chat_id: &str,
        rx: &mut broadcast::Receiver<DaemonEvent>,
    ) -> Result<AgentOutcome, AgentPortError> {
        use broadcast::error::TryRecvError;
        loop {
            match rx.try_recv() {
                Ok(event) => {
                    if let Some(reason) = terminal_reason(&event, chat_id) {
                        return Ok(self.outcome(chat_id, reason).await);
                    }
                }
                Err(TryRecvError::Lagged(_)) => {}
                Err(TryRecvError::Empty | TryRecvError::Closed) => {
                    return Err(AgentPortError(STOPPED_UNWATCHED.to_string()));
                }
            }
        }
    }

    /// Returns once no restart is pending, or fails when the run is cancelled meanwhile.
    async fn wait_out_restart(&self, chat_id: &str) -> Result<(), AgentPortError> {
        let cancelled = Arc::new(Notify::new());
        self.waiting
            .lock_recover()
            .insert(chat_id.to_owned(), cancelled.clone());
        let waited = tokio::select! {
            biased;
            () = cancelled.notified() => Err(AgentPortError("agent chat stopped".to_string())),
            () = self.chats.restart_over() => Ok(()),
        };
        self.waiting.lock_recover().remove(chat_id);
        waited
    }

    async fn outcome(&self, chat_id: &str, reason: ChatUpdatedReason) -> AgentOutcome {
        match reason {
            ChatUpdatedReason::Completed => AgentOutcome::Completed {
                final_text: self.chats.last_assistant_text(chat_id).await,
            },
            ChatUpdatedReason::Error => AgentOutcome::Errored,
            ChatUpdatedReason::Interrupted => AgentOutcome::Interrupted,
        }
    }
}

fn terminal_reason(event: &DaemonEvent, chat_id: &str) -> Option<ChatUpdatedReason> {
    match event {
        DaemonEvent::ChatUpdated { chat, reason } if chat.id == chat_id => *reason,
        _ => None,
    }
}

impl AgentPort for DaemonAgentPort {
    fn start(&self, request: AgentRequest) -> BoxFuture<'_, Result<AgentHandle, AgentStartError>> {
        Box::pin(async move {
            let project_id = self
                .resolve_project_id(request.project_id.as_deref())
                .await?;
            if request.auto_approve.as_ref().is_some_and(|a| !a.is_empty()) {
                tracing::warn!(
                    "ask_agent auto-approve scope is not supported by the chat manager yet (R6); option ignored"
                );
            }
            if !request.attachments.is_empty() {
                tracing::warn!(
                    "ask_agent attachments have no storage path yet (A9 authoring-only); ignored"
                );
            }

            let branch_name = request.worktree.as_ref().map(|w| w.branch_name.as_str());
            let chat_id = self
                .chats
                .create_chat(
                    &project_id,
                    &request.adapter_id,
                    request.model.as_deref(),
                    request.permission_mode.as_deref(),
                    branch_name,
                    &request.run_id,
                )
                .await
                .map_err(step_error)?;

            if let Some(worktree) = &request.worktree {
                let base = self
                    .resolve_base_branch(&project_id, worktree.base_branch.as_deref())
                    .await?;
                self.chats
                    .enable_or_reuse_worktree(&chat_id, &base, &worktree.branch_name)
                    .await
                    .map_err(step_error)?;
            }

            self.expect_turn(&chat_id);
            if let Err(err) = self.chats.send_message(&chat_id, &request.prompt).await {
                self.chats.set_step(&chat_id, false);
                self.pending.lock_recover().remove(&chat_id);
                if matches!(err, SendError::Restarting) {
                    // The step runs again and opens a chat of its own.
                    self.chats.discard_unsent(&chat_id).await;
                    return Err(AgentStartError::Held);
                }
                return Err(step_error(err).into());
            }
            Ok(AgentHandle { chat_id })
        })
    }

    fn watch<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<AgentOutcome, AgentPortError>> {
        Box::pin(async move {
            let pending = self.pending.lock_recover().remove(chat_id);
            let rx = match pending {
                Some(rx) => rx,
                // A re-attach: subscribe before reading the chat, so a turn that ends in between stays buffered.
                None => {
                    let mut rx = self.broadcast.subscribe();
                    self.chats.set_step(chat_id, true);
                    if !self.chats.is_busy(chat_id) {
                        let settled = self.settle_from_buffer(chat_id, &mut rx).await;
                        self.chats.set_step(chat_id, false);
                        return settled;
                    }
                    rx
                }
            };
            let ended = self.wait_terminal(chat_id, rx).await;
            self.chats.set_step(chat_id, false);
            ended
        })
    }

    fn retry<'a>(
        &'a self,
        chat_id: &'a str,
        correction: &'a str,
    ) -> BoxFuture<'a, Result<AgentOutcome, AgentPortError>> {
        Box::pin(async move {
            loop {
                self.wait_out_restart(chat_id).await?;
                let rx = self.broadcast.subscribe();
                self.chats.set_step(chat_id, true);
                let ended = match self.chats.send_message(chat_id, correction).await {
                    Err(SendError::Restarting) => continue,
                    Err(err) => Err(step_error(err)),
                    Ok(()) => self.wait_terminal(chat_id, rx).await,
                };
                self.chats.set_step(chat_id, false);
                return ended;
            }
        })
    }

    fn cancel<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<(), AgentPortError>> {
        Box::pin(async move {
            if let Some(waiting) = self.waiting.lock_recover().remove(chat_id) {
                waiting.notify_one();
            }
            self.chats.interrupt(chat_id).await;
            self.chats.set_step(chat_id, false);
            Ok(())
        })
    }
}

/// A chat-system refusal becomes the ask_agent step's error, by its text.
fn step_error(err: impl std::fmt::Display) -> AgentPortError {
    AgentPortError(err.to_string())
}
