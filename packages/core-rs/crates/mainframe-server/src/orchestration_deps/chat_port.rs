//! `OrchestrationPort` over the live daemon.

use std::sync::Arc;

use mainframe_adapter_api::AdapterRegistry;
use mainframe_chat::chat_manager::ChatManager;
use mainframe_orchestration::errors::{PortError, cap_chars};
use mainframe_orchestration::ports::{
    AdapterView, BoxFuture, ChatView, LaunchDefaults, LaunchRequest, OrchestrationPort,
    PendingPermissionView, SteerOutcome, SteerReceipt,
};
use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{Chat, ChatMessage, ChatStatus, NO_PROJECT_ID, ProcessState};
use mainframe_types::events::DaemonEvent;
use mainframe_types::settings::ExecutionMode;
use tokio::sync::broadcast;

use crate::db::Db;

#[path = "chat_port_steer.rs"]
mod steer;

const PERMISSION_SUMMARY_CHARS: usize = 200;

pub struct DaemonOrchestrationPort {
    pub(super) chats: Arc<ChatManager>,
    pub(super) db: Db,
    pub(super) adapters: Arc<AdapterRegistry>,
    broadcast: broadcast::Sender<DaemonEvent>,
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
        let effort = session.and_then(|session| session.applied_effort());
        let mut view = chat_view(chat, pending, queued);
        view.background_work |= provider_busy;
        view.effort = effort;
        view
    }
}

fn permission_view(request: &ControlRequest) -> PendingPermissionView {
    let input = serde_json::to_string(&request.input).unwrap_or_default();
    PendingPermissionView {
        tool_name: request.tool_name.clone(),
        summary: cap_chars(&input, PERMISSION_SUMMARY_CHARS),
    }
}

/// The adapter-neutral view. `working` covers a live turn and prompts the
/// CLI still holds in its own queue. Provenance comes off the `Chat` itself.
fn chat_view(chat: Chat, pending: Option<PendingPermissionView>, queued: usize) -> ChatView {
    let turn_running = chat.process_state == Some(Some(ProcessState::Working));
    let parent_chat_id = chat.parent_chat_id.flatten();
    let delegated =
        parent_chat_id.is_some() && parent_chat_id == chat.orchestration.created_by_chat_id;
    ChatView {
        id: chat.id,
        project_id: chat.project_id,
        title: chat.title,
        adapter_id: chat.adapter_id,
        model: chat.model,
        effort: None,
        permission_mode: chat.permission_mode.unwrap_or(ExecutionMode::Default),
        plan_mode: chat.plan_mode.unwrap_or(false),
        status: chat.status,
        working: turn_running || queued > 0,
        background_work: chat.background_activity.is_some(),
        queued_only: !turn_running && queued > 0,
        pending_permission: pending,
        temporary: chat.temporary,
        automation: chat.automation_run_id.is_some() && !delegated,
        parent_chat_id,
        created_by_chat_id: chat.orchestration.created_by_chat_id,
        task_id: chat.orchestration.delegation.map(|d| d.task_id),
        worktree_path: chat.worktree_path,
        branch_name: chat.branch_name,
        created_at: chat.created_at,
        updated_at: chat.updated_at,
    }
}

impl OrchestrationPort for DaemonOrchestrationPort {
    fn chat<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Result<Option<ChatView>, PortError>> {
        Box::pin(async move {
            let chat = self
                .chats
                .try_get_chat(chat_id)
                .map_err(|error| PortError::Internal(error.to_string()))?;
            Ok(match chat {
                Some(chat) => Some(self.view(chat).await),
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
                if !chat.temporary && (include_archived || chat.status != ChatStatus::Archived) {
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
        Box::pin(async move {
            if project_id == NO_PROJECT_ID {
                return true;
            }
            let id = project_id.to_string();
            match self.db.call(move |d| d.projects.get(&id)).await {
                Ok(project) => project.is_some(),
                Err(err) => {
                    tracing::warn!(project_id, error = %err, "failed to read project");
                    false
                }
            }
        })
    }

    fn messages<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Vec<ChatMessage>> {
        Box::pin(async move { self.chats.get_messages(chat_id).await })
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

    fn launch_defaults<'a>(
        &'a self,
        adapter_id: &'a str,
        project_id: &'a str,
        directory: Option<&'a str>,
    ) -> BoxFuture<'a, LaunchDefaults> {
        Box::pin(self.defaults_for(adapter_id, project_id, directory))
    }

    fn launch_chat(&self, request: LaunchRequest) -> BoxFuture<'_, Result<ChatView, PortError>> {
        Box::pin(async move { self.launch(request).await })
    }

    fn retire_chat<'a>(&'a self, chat_id: &'a str, delete_worktree: bool) -> BoxFuture<'a, ()> {
        Box::pin(async move { self.chats.archive_chat(chat_id, delete_worktree).await })
    }

    fn send<'a>(&'a self, chat_id: &'a str, text: &'a str) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(async move {
            self.chats
                .send_message(chat_id, text, None, None)
                .await
                .map_err(|err| PortError::Internal(err.to_string()))
        })
    }

    fn send_task_result<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
        title: &'a str,
        task_ids: &'a [String],
    ) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(async move {
            self.chats
                .enqueue_task_result(chat_id, text, title, task_ids)
                .await
                .map_err(|err| PortError::Internal(err.to_string()))
        })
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
        task_ids: &'a [String],
    ) -> BoxFuture<'a, Result<bool, PortError>> {
        Box::pin(self.transcript_holds(chat_id, input_id, task_ids))
    }

    fn steer<'a>(
        &'a self,
        chat_id: &'a str,
        text: &'a str,
    ) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(async move {
            self.chats
                .steer_message(chat_id, text)
                .await
                .map_err(|err| PortError::Internal(err.to_string()))
        })
    }

    fn interrupt<'a>(
        &'a self,
        chat_id: &'a str,
    ) -> BoxFuture<'a, Result<mainframe_types::adapter::InterruptOutcome, PortError>> {
        Box::pin(async move {
            if !self
                .chats
                .get_chat(chat_id)
                .is_some_and(|chat| chat.adapter_id == "codex")
            {
                self.chats.interrupt_chat(chat_id).await;
                return Ok(mainframe_types::adapter::InterruptOutcome::Stopped);
            }
            self.chats
                .stop_chat(chat_id)
                .await
                .map_err(|err| PortError::Internal(err.to_string()))
        })
    }

    fn subscribe(&self) -> broadcast::Receiver<DaemonEvent> {
        self.broadcast.subscribe()
    }

    fn emit(&self, event: DaemonEvent) {
        // No receivers only means no client is connected; nothing to do.
        let _ = self.broadcast.send(event);
    }

    fn chat_changed(&self, chat_id: &str) {
        self.chats.refresh_agent_lineage(chat_id);
    }
}
