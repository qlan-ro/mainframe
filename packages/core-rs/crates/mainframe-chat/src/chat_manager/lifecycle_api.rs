//! Lifecycle and permission delegations off the `ChatManager` facade.
use super::*;
use crate::chat_teardown::TeardownMode;
use crate::lifecycle_manager::StopScope;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    pub async fn create_chat(&self, new_chat: NewChat) -> Result<Chat, LifecycleError> {
        self.lifecycle.create_chat(new_chat, None, None).await
    }

    pub async fn create_private_fork(
        &self,
        new_chat: NewChat,
        fork: &mainframe_types::private_fork::NewPrivateFork,
    ) -> Result<mainframe_types::private_fork::PrivateForkOutcome, LifecycleError> {
        self.lifecycle.create_private_fork(new_chat, fork).await
    }

    /// `createChatWithDefaults` — like `create_chat` but fills unset model/mode/
    /// plan-mode from the adapter's persisted provider defaults. Backs
    /// `POST /api/chats`.
    pub async fn create_chat_with_defaults(
        &self,
        new_chat: NewChat,
        worktree_path: Option<&str>,
        branch_name: Option<&str>,
    ) -> Result<Chat, LifecycleError> {
        self.lifecycle
            .create_chat_with_defaults(new_chat, worktree_path, branch_name)
            .await
    }

    pub async fn resume_chat(&self, chat_id: &str) {
        self.lifecycle.resume_chat(chat_id).await;
    }

    pub async fn resume_transcript(&self, chat_id: &str) {
        self.lifecycle.load_transcript(chat_id).await;
        self.lifecycle.finish_resume_in_background(chat_id);
    }

    pub async fn resume_idle_codex_on_open(&self, chat_id: &str) {
        self.lifecycle.resume_idle_codex_on_open(chat_id).await;
    }

    /// Trust the chat's workspace in `~/.claude.json` (path derived server-side
    /// from the chat). Backs `POST /api/chats/:id/trust-workspace`.
    pub async fn trust_workspace(&self, chat_id: &str) -> Result<(), TrustWorkspaceError> {
        let chat = self
            .shared
            .deps
            .chats_get(chat_id)?
            .ok_or_else(|| TrustWorkspaceError::ChatNotFound(chat_id.to_string()))?;
        let project_path = self
            .shared
            .deps
            .chat_project_path(&chat)
            .ok_or_else(|| TrustWorkspaceError::ProjectNotFound(chat.project_id.clone()))?;
        let effective_path = chat.worktree_path.unwrap_or(project_path);
        self.shared
            .deps
            .write_workspace_trust(&effective_path)
            .await
            .map_err(TrustWorkspaceError::Write)
    }

    /// A chat left on screen through an idle offload keeps its facade session
    /// (`idle_offload.rs` deliberately emits no `ChatEnded`), so a reload here
    /// — or via `start_chat`'s own internal `load_chat` call on a resumed send
    /// — rebuilds the cache under the transcript's own ids, different from the
    /// ids that session cached live for the same items.
    /// `ChatLifecycleManager::do_load_chat` notifies `Resync` itself when it
    /// actually reloads, so BOTH paths cover it — see the module note there.
    pub async fn load_chat(&self, chat_id: &str) {
        self.lifecycle.load_chat(chat_id).await;
    }

    pub async fn start_chat(&self, chat_id: &str) {
        self.lifecycle.start_chat(chat_id).await;
    }

    /// The user's Stop: delegated work is cancelled before the turn stops.
    /// A failure is also reported on the chat as an error event.
    pub async fn interrupt_chat(
        &self,
        chat_id: &str,
    ) -> Result<mainframe_types::adapter::InterruptOutcome, SendError> {
        self.stop_chat(chat_id).await.inspect_err(|error| {
            self.emit(DaemonEvent::Error {
                chat_id: Some(chat_id.to_owned()),
                error: error.to_string(),
            });
        })
    }

    /// Stops the chat's background tasks without stopping its session.
    pub async fn kill_background_tasks(&self, chat_id: &str) {
        self.lifecycle.kill_tasks(chat_id).await;
    }

    pub fn turn_is_stalled(&self, chat_id: &str) -> bool {
        if self.shared.permissions.lock_recover().has_pending(chat_id) {
            return false;
        }
        let session = self.shared.active(chat_id).and_then(|cell| {
            let guard = cell.lock_recover();
            (guard.chat.process_state == Some(Some(ProcessState::Working)))
                .then(|| guard.session.clone())
                .flatten()
        });
        session.is_some_and(|session| session.turn_is_stalled(mainframe_types::time::now_ms()))
    }

    /// Holds the queue while the turn stops. A Stop that fails leaves the
    /// queue as it found it.
    pub async fn stop_chat(
        &self,
        chat_id: &str,
    ) -> Result<mainframe_types::adapter::InterruptOutcome, SendError> {
        self.stop(chat_id, StopScope::Everything).await
    }

    pub async fn stop_turn(
        &self,
        chat_id: &str,
    ) -> Result<mainframe_types::adapter::InterruptOutcome, SendError> {
        self.stop(chat_id, StopScope::Turn).await
    }

    async fn stop(
        &self,
        chat_id: &str,
        scope: StopScope,
    ) -> Result<mainframe_types::adapter::InterruptOutcome, SendError> {
        let _queue_control = self
            .handoff_locks
            .acquire(&format!("queue-control:{chat_id}"))
            .await;
        let hold = self.hold_queue_for_stop(chat_id)?;
        self.lifecycle.orchestration().stopping(chat_id).await;
        let stopped = self.lifecycle.interrupt_scoped(chat_id, scope).await;
        self.settle_stop(chat_id, hold, stopped.is_ok()).await;
        Ok(stopped?)
    }

    /// Attaches the orchestration MCP hooks (daemon boot, once). Until then
    /// chats spawn without the tools.
    pub fn set_orchestration_hooks(
        &self,
        hooks: Arc<dyn crate::orchestration_hooks::OrchestrationHooks>,
    ) {
        self.lifecycle.orchestration().attach(hooks);
    }

    /// [`try_archive_chat`](Self::try_archive_chat) for callers with no one to
    /// tell: a refusal is logged.
    pub async fn archive_chat(
        &self,
        chat_id: &str,
        delete_worktree: bool,
    ) -> Option<mainframe_services::workspace::WorktreeRemoval> {
        match self.try_archive_chat(chat_id, delete_worktree).await {
            Ok(removal) => removal,
            Err(error) => {
                tracing::warn!(chat_id, %error, "chat not archived");
                None
            }
        }
    }

    /// No session starts in the chat or its side chat until this returns. Both
    /// stop their tasks and sessions first: one that will not stop refuses the
    /// archive before anything is torn down. The side chat is then discarded
    /// before the worktree removal `delete_worktree` may trigger.
    pub async fn try_archive_chat(
        &self,
        chat_id: &str,
        delete_worktree: bool,
    ) -> Result<Option<mainframe_services::workspace::WorktreeRemoval>, ArchiveError> {
        let side_chat_id =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id), Ok(None))
                .and_then(|chat| chat.side_chat_id);
        let held: Vec<&str> = side_chat_id
            .iter()
            .map(String::as_str)
            .chain([chat_id])
            .collect();
        let _closing = self.lifecycle.claim_closing(&held).await;
        if let Some(side_chat_id) = &side_chat_id {
            self.lifecycle
                .stop_with_tasks(side_chat_id)
                .await
                .map_err(|source| ArchiveError::SessionWouldNotStop {
                    chat_id: side_chat_id.clone(),
                    source,
                })?;
        }
        let stopped = self.lifecycle.stop_for_archive(chat_id).await?;
        let written = storage_event!(
            self.shared, Some(chat_id); self.close_maintenance_queue(chat_id).await, Ok(None)
        );
        self.lifecycle.orchestration().stopping(chat_id).await;
        if let Some(side_chat_id) = side_chat_id
            && let Err(err) = self.discard_chat(&side_chat_id).await
        {
            tracing::warn!(chat_id, side_chat_id, error = %err, "failed to discard side chat before archiving its parent");
        }
        let removal = self
            .lifecycle
            .finish_archive_chat(chat_id, delete_worktree, stopped)
            .await;
        self.settle_closed_queue(chat_id, written).await;
        self.teardown.clear(chat_id, TeardownMode::Archive);
        self.shared.deps.tracker_remove_chat(chat_id);
        self.event_handler
            .notify_chat_surface(crate::chat_surface::ChatSurfaceEvent::ChatEnded {
                chat_id: chat_id.to_string(),
            });
        Ok(removal)
    }

    pub async fn end_chat(&self, chat_id: &str) {
        let written =
            storage_event!(self.shared, Some(chat_id); self.close_maintenance_queue(chat_id).await);
        self.lifecycle.end_chat(chat_id).await;
        self.settle_closed_queue(chat_id, written).await;
        self.teardown.clear(chat_id, TeardownMode::End);
        self.shared.deps.tracker_remove_chat(chat_id);
        self.event_handler
            .notify_chat_surface(crate::chat_surface::ChatSurfaceEvent::ChatEnded {
                chat_id: chat_id.to_string(),
            });
    }

    pub fn unarchive_chat(&self, chat_id: &str) -> Option<Chat> {
        let update = storage_event!(
            self.shared, Some(chat_id);
            self.shared.prepare_update(
                chat_id,
                &ChatPatch {
                    status: Some(mainframe_types::chat::ChatStatus::Active),
                    ..Default::default()
                },
            ),
            None
        );
        let chat =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id), None)?;
        update.emit(chat.clone(), None);
        Some(chat)
    }

    /// A title a user or client chose, stored normalized. A title generated
    /// before it never replaces it. Returns the stored title.
    pub fn rename_chat(&self, chat_id: &str, title: &str) -> Result<String, RenameError> {
        self.lifecycle.rename(chat_id, title)
    }

    pub async fn respond_to_permission(
        &self,
        chat_id: &str,
        response: ControlResponse,
    ) -> Result<(), PermissionError> {
        info!(
            chat_id,
            behavior = ?response.behavior,
            tool_name = ?response.tool_name,
            "permission answered"
        );
        self.permission_handler
            .respond_to_permission(chat_id, response)
            .await
    }

    pub async fn get_pending_permission(
        &self,
        chat_id: &str,
    ) -> Option<mainframe_types::adapter::ControlRequest> {
        self.permission_handler
            .get_pending_permission(chat_id)
            .await
    }

    pub fn has_pending_permission(&self, chat_id: &str) -> bool {
        self.permission_handler.has_pending_permission(chat_id)
    }

    /// Every request the chat's clients are shown, oldest first.
    pub fn pending_permissions(
        &self,
        chat_id: &str,
    ) -> Vec<mainframe_types::adapter::ControlRequest> {
        self.permission_handler
            .pending_permissions_as_known(chat_id)
    }
}
