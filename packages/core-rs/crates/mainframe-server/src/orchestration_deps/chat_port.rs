//! `OrchestrationPort` over the live daemon.

use std::sync::Arc;

use mainframe_adapter_api::{AdapterError, AdapterRegistry};
use mainframe_chat::chat_manager::{ChatManager, SendError};
use mainframe_orchestration::errors::{ErrorCode, PortError, ToolError};
use mainframe_orchestration::ports::{
    AdapterView, BoxFuture, ChatView, LaunchDefaults, LaunchRequest, LaunchWorkspace,
    OrchestrationPort, PendingPermissionView, ProjectView, SteerOutcome, SteerReceipt,
};
use mainframe_types::chat::{Chat, ChatMessage, ChatStatus};
use mainframe_types::events::DaemonEvent;
use mainframe_types::model_choice::CliDefaults;
use mainframe_types::orchestration::QueuedTaskResult;
use tokio::sync::broadcast;

use crate::db::Db;

#[path = "chat_port_projects.rs"]
mod projects;
#[path = "chat_port_steer.rs"]
mod steer;
#[path = "chat_port_view.rs"]
mod view;

use view::{chat_view, permission_view};

pub struct DaemonOrchestrationPort {
    pub(super) chats: Arc<ChatManager>,
    pub(super) db: Db,
    pub(super) adapters: Arc<AdapterRegistry>,
    broadcast: broadcast::Sender<DaemonEvent>,
}

/// `Unavailable` carries a text of ours that says what to do, and nothing else.
pub(super) fn not_sent(error: SendError) -> PortError {
    match error {
        SendError::Adapter(AdapterError::Unavailable(why)) => {
            PortError::Public(ToolError::new(ErrorCode::OrchestrationError, why))
        }
        other => PortError::Internal(other.to_string()),
    }
}

impl DaemonOrchestrationPort {
    pub fn new(
        chats: Arc<ChatManager>,
        db: Db,
        adapters: Arc<AdapterRegistry>,
        broadcast: broadcast::Sender<DaemonEvent>,
    ) -> Self {
        Self {
            chats,
            db,
            adapters,
            broadcast,
        }
    }

    async fn pending_permission(&self, chat_id: &str) -> Option<PendingPermissionView> {
        if !self.chats.has_pending_permission(chat_id) {
            return None;
        }
        let request = self.chats.get_pending_permission(chat_id).await?;
        Some(permission_view(&request))
    }

    pub(super) async fn view(&self, chat: Chat) -> ChatView {
        let pending = self.pending_permission(&chat.id).await;
        let queued = self.chats.queued_message_count(&chat.id);
        let session = self.chats.get_session_for_chat(&chat.id);
        let provider_busy = session.as_ref().is_some_and(|session| {
            session.work_quiescence() != mainframe_adapter_api::adapter::InputQuiescence::Quiet
        });
        let mut view = chat_view(chat, pending, queued);
        view.awaits_key = self.chats.awaits_env_key(&view.id);
        view.background_work |= provider_busy;
        view.cut_short = self.chats.was_cut_short(&view.id);
        view.effort = session.and_then(|session| session.effort().applied);
        view
    }
}

impl OrchestrationPort for DaemonOrchestrationPort {
    fn chat<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<Option<ChatView>, PortError>> {
        Box::pin(async move {
            // Before the chat: once this is false again, the chat shows how the close ended.
            let closing = self.chats.is_closing(chat_id);
            let chat = self
                .chats
                .try_get_chat(chat_id)
                .map_err(|error| PortError::Internal(error.to_string()))?;
            Ok(match chat {
                Some(chat) => Some(ChatView {
                    closing,
                    ..self.view(chat).await
                }),
                None => None,
            })
        })
    }

    fn list_chats<'a>(
        &'a self,
        project_id: &'a str,
        include_archived: bool,
    ) -> BoxFuture<'a, Result<Vec<ChatView>, PortError>> {
        Box::pin(async move {
            let chats = self
                .chats
                .list_chats(project_id)
                .map_err(|error| PortError::Internal(error.to_string()))?;
            let mut views = Vec::with_capacity(chats.len());
            for chat in chats {
                let wanted = include_archived || chat.status != ChatStatus::Archived;
                if !chat.temporary && !chat.is_replaced() && wanted {
                    let view = self.view(chat).await;
                    if view.is_agent_addressable() {
                        views.push(view);
                    }
                }
            }
            Ok(views)
        })
    }

    fn project_exists<'a>(&'a self, project_id: &'a str) -> BoxFuture<'a, bool> {
        Box::pin(projects::exists(&self.db, project_id))
    }

    fn projects(&self) -> BoxFuture<'_, Result<Vec<ProjectView>, PortError>> {
        Box::pin(projects::list(&self.db))
    }

    fn messages<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Vec<ChatMessage>> {
        Box::pin(async move { Arc::unwrap_or_clone(self.chats.get_messages(chat_id).await) })
    }

    fn adapters(&self) -> BoxFuture<'_, Vec<AdapterView>> {
        Box::pin(async move {
            let infos = self.adapters.list().await;
            infos
                .into_iter()
                .map(|info| AdapterView {
                    steer: self
                        .adapters
                        .get(&info.id)
                        .is_some_and(|a| a.supports_steer()),
                    available: info.installed,
                    unavailable_reason: (!info.installed).then(|| "not installed".to_string()),
                    auto_mode: info.capabilities.auto_mode,
                    id: info.id,
                    name: info.name,
                    installed: info.installed,
                    models: info.models,
                })
                .collect()
        })
    }

    fn launch_defaults<'a>(&'a self, adapter_id: &'a str) -> BoxFuture<'a, LaunchDefaults> {
        Box::pin(self.provider_defaults(adapter_id))
    }

    fn cli_defaults<'a>(
        &'a self,
        adapter_id: &'a str,
        project_id: &'a str,
        workspace: &'a LaunchWorkspace,
    ) -> BoxFuture<'a, Result<Option<CliDefaults>, PortError>> {
        Box::pin(self.configured_defaults(adapter_id, project_id, workspace))
    }

    fn configured_model<'a>(
        &'a self,
        adapter_id: &'a str,
        project_id: &'a str,
        workspace: &'a LaunchWorkspace,
    ) -> BoxFuture<'a, Result<Option<String>, PortError>> {
        Box::pin(self.model_in(adapter_id, project_id, workspace))
    }

    fn launch_chat(&self, request: LaunchRequest) -> BoxFuture<'_, Result<ChatView, PortError>> {
        Box::pin(async move { self.launch(request).await })
    }

    fn retire_chat<'a>(&'a self, chat_id: &'a str, delete_worktree: bool) -> BoxFuture<'a, ()> {
        Box::pin(async move {
            self.chats.archive_chat(chat_id, delete_worktree).await;
        })
    }

    fn awaits_setup(&self, chat_id: &str) -> Option<BoxFuture<'static, ()>> {
        self.chats.worktree_setups().held(chat_id)
    }

    fn send<'a>(&'a self, chat_id: &'a str, text: &'a str) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(async move {
            self.chats
                .send_agent_message(chat_id, text)
                .await
                .map_err(not_sent)
        })
    }

    fn send_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
        title: &'a str,
        results: &'a [QueuedTaskResult],
    ) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(self.queue_result(chat_id, text, title, results))
    }

    fn withdraw_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        task_id: &'a str,
        wanted: &'a (dyn Fn() -> bool + Send + Sync),
    ) -> BoxFuture<'a, Option<String>> {
        Box::pin(self.withdraw_result(chat_id, task_id, wanted))
    }

    fn steer_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
        input_id: &'a str,
    ) -> BoxFuture<'a, SteerOutcome> {
        Box::pin(self.steer_input(chat_id, text, input_id))
    }

    fn steer_receipt(&self, chat_id: &str, input_id: &str) -> SteerReceipt {
        self.input_receipt(chat_id, input_id)
    }

    fn provider_received<'a>(
        &'a self,
        chat_id: &'a str,
        input_id: &'a str,
        matches: &'a mut (dyn FnMut(&str) -> bool + Send),
    ) -> BoxFuture<'a, Result<bool, PortError>> {
        Box::pin(self.transcript_holds(chat_id, input_id, matches))
    }

    fn steer<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
    ) -> BoxFuture<'a, Result<bool, PortError>> {
        Box::pin(async move {
            self.chats
                .steer_message(chat_id, text)
                .await
                .map_err(not_sent)
        })
    }

    fn interrupt<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<mainframe_types::adapter::InterruptOutcome, PortError>> {
        Box::pin(async move {
            let codex = self
                .chats
                .get_chat(chat_id)
                .is_some_and(|chat| chat.adapter_id == "codex");
            let stopped = if codex {
                self.chats.stop_chat(chat_id).await
            } else {
                self.chats.interrupt_chat(chat_id).await
            };
            stopped.map_err(|err| PortError::Internal(err.to_string()))
        })
    }

    fn subscribe(&self) -> broadcast::Receiver<DaemonEvent> {
        self.broadcast.subscribe()
    }

    fn session_name(&self, chat_id: &str) -> String {
        self.chats.session_name(chat_id)
    }

    fn notice(&self, chat_id: &str, text: &str) {
        self.chats.notice(chat_id, text);
    }

    fn emit(&self, event: DaemonEvent) {
        // No receivers only means no client is connected; nothing to do.
        let _ = self.broadcast.send(event);
    }

    fn chat_changed(&self, chat_id: &str) {
        self.chats.refresh_agent_lineage(chat_id);
    }
}
