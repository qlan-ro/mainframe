//! Lifecycle and permission delegations off the `ChatManager` facade.
use super::*;
use crate::chat_teardown::TeardownMode;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    pub async fn create_chat(&self, new_chat: NewChat) -> Result<Chat, LifecycleError> {
        self.lifecycle.create_chat(new_chat, None, None).await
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
            .projects_get_path(&chat.project_id)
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
    pub async fn interrupt_chat(&self, chat_id: &str) {
        if let Err(error) = self.stop_chat(chat_id).await {
            self.emit(DaemonEvent::Error {
                chat_id: Some(chat_id.to_owned()),
                error: error.to_string(),
            });
        }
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

    pub async fn stop_chat(
        &self,
        chat_id: &str,
    ) -> Result<mainframe_types::adapter::InterruptOutcome, SendError> {
        let _queue_control = self
            .handoff_locks
            .acquire(&format!("queue-control:{chat_id}"))
            .await;
        if self
            .get_chat(chat_id)
            .is_some_and(|chat| holds_turn_queue(&chat.adapter_id))
        {
            let outcome = self.shared.persist_queue_pause(chat_id, "Stopped");
            if outcome.changed {
                self.notify_queue_changed(chat_id);
            }
            outcome.save_result?;
        } else {
            self.cancel_maintenance_queue(chat_id).await?;
        }
        self.lifecycle.orchestration().stopping(chat_id).await;
        Ok(self.lifecycle.interrupt_chat(chat_id).await?)
    }

    /// Attaches the orchestration MCP hooks (daemon boot, once). Until then
    /// chats spawn without the tools.
    pub fn set_orchestration_hooks(
        &self,
        hooks: Arc<dyn crate::orchestration_hooks::OrchestrationHooks>,
    ) {
        self.lifecycle.orchestration().attach(hooks);
    }

    /// A chat's side chat (if any) is discarded before the lifecycle archive
    /// runs — the worktree removal `delete_worktree` may trigger happens there,
    /// and discarding first keeps the side chat from referencing a worktree the
    /// archive is about to remove.
    pub async fn archive_chat(&self, chat_id: &str, delete_worktree: bool) {
        storage_event!(self.shared, Some(chat_id); self.cancel_maintenance_queue(chat_id).await);
        self.lifecycle.orchestration().stopping(chat_id).await;
        if let Some(chat) =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id))
            && let Some(side_chat_id) = chat.side_chat_id.clone()
            && let Err(err) = self.discard_chat(&side_chat_id).await
        {
            tracing::warn!(chat_id, side_chat_id, error = %err, "failed to discard side chat before archiving its parent");
        }
        self.lifecycle.archive_chat(chat_id, delete_worktree).await;
        self.teardown.clear(chat_id, TeardownMode::Archive);
        self.shared.deps.tracker_remove_chat(chat_id);
        self.event_handler
            .notify_chat_surface(crate::chat_surface::ChatSurfaceEvent::ChatEnded {
                chat_id: chat_id.to_string(),
            });
    }

    pub async fn end_chat(&self, chat_id: &str) {
        storage_event!(self.shared, Some(chat_id); self.cancel_maintenance_queue(chat_id).await);
        self.lifecycle.end_chat(chat_id).await;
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

    pub fn rename_chat(&self, chat_id: &str, title: &str) {
        let update = storage_event!(
            self.shared, Some(chat_id);
            self.shared.prepare_update(
                chat_id,
                &ChatPatch {
                    title: Some(title.to_string()),
                    ..Default::default()
                },
            )
        );
        if let Some(cell) = self.get_active(chat_id) {
            cell.lock_recover().chat.title = Some(title.to_string());
        }
        if let Some(chat) =
            storage_event!(self.shared, Some(chat_id); self.shared.deps.chats_get(chat_id))
        {
            update.emit(chat, None);
        }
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
}

impl ChatManager {
    pub(super) async fn cancel_maintenance_queue(
        &self,
        chat_id: &str,
    ) -> Result<(), mainframe_types::seam_error::SeamError> {
        let inputs = self.shared.deps.idle_queue_list(chat_id)?;
        // Disarmed under the write gate first, so no final check admits a
        // row meanwhile; the store is updated after the gate is released.
        self.shared.with_queue_write_gate(chat_id, |gate| {
            for input in &inputs {
                gate.disarm(&input.uuid);
            }
        });
        for input in inputs {
            if self.cancelled_input_may_have_arrived(chat_id, &input).await {
                self.shared.deps.idle_queue_remove(chat_id, &input.uuid)?;
            } else {
                self.shared.deps.idle_queue_discard(chat_id, &input.uuid)?;
            }
            self.remove_queued_ref(chat_id, &input.uuid);
            self.shared
                .messages
                .lock_recover()
                .remove_by_id(chat_id, &input.message.id);
        }
        Ok(())
    }

    /// A task result written without a receipt is unsent only when the
    /// provider's transcript lacks it.
    async fn cancelled_input_may_have_arrived(
        &self,
        chat_id: &str,
        input: &mainframe_db::idle_compaction_queue::QueuedInput,
    ) -> bool {
        use mainframe_db::idle_compaction_queue::DeliveryState;
        if input.delivery != DeliveryState::Unconfirmed || input.task_result_title().is_none() {
            return false;
        }
        let markers = super::task_result_retry::result_markers(input);
        self.provider_received_input(chat_id, &input.uuid, &markers)
            .await
            .unwrap_or_else(|error| {
                tracing::warn!(chat_id, %error, "cancelled task result kept as delivered");
                true
            })
    }
}
