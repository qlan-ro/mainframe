//! Config and worktree delegations off the `ChatManager` facade.
use super::*;

impl ChatManager {
    pub async fn update_chat_config_checked<F>(
        &self,
        chat_id: &str,
        changes: crate::config_manager::ConfigUpdate,
        guard: &F,
    ) -> Result<(), ConfigError>
    where
        F: Fn(&Chat) -> Result<(), ConfigError> + Send + Sync,
    {
        self.lifecycle.load_chat(chat_id).await;
        self.config.update_checked(chat_id, changes, guard).await
    }

    pub async fn update_chat_config(
        &self,
        chat_id: &str,
        adapter_id: Option<String>,
        model: Option<String>,
        permission_mode: Option<ExecutionMode>,
        plan_mode: Option<bool>,
    ) -> Result<(), ConfigError> {
        // Rebuild an offloaded cell before the edit: a chat opened in the UI
        // but left unsent past the idle threshold has no registry cell, and
        // `ChatConfigManager::require_active_chat` would otherwise fail with
        // "Chat {id} not found". `load_chat` skips (and touches) when the cell
        // already exists, and waits out any in-flight offload when it does not,
        // so this is a no-op for the common case.
        self.lifecycle.load_chat(chat_id).await;
        self.config
            .update_chat_config(chat_id, adapter_id, model, permission_mode, plan_mode)
            .await
    }

    /// A side chat moves with its parent, so its running turn blocks the move too.
    fn is_rebind_blocked(&self, chat_id: &str) -> bool {
        let side_chat = || self.shared.chat_or_db(chat_id)?.side_chat_id;
        self.is_chat_working(chat_id) || side_chat().is_some_and(|id| self.is_chat_working(&id))
    }

    /// Every worktree rebind below stops and restarts the CLI, so each refuses
    /// while a turn is in flight rather than cutting the answer off.
    pub async fn enable_worktree(
        &self,
        chat_id: &str,
        base_branch: &str,
        branch_name: &str,
    ) -> Result<(), ConfigError> {
        // See `update_chat_config`'s matching call: rebuild before the
        // `is_chat_working` check sees the cell.
        self.lifecycle.load_chat(chat_id).await;
        if self.is_rebind_blocked(chat_id) {
            return Err(ConfigError::ChatBusy);
        }
        self.config
            .enable_worktree(chat_id, base_branch, branch_name)
            .await
    }

    /// `enable_worktree` that reuses `branch_name` when it already exists; see
    /// `ChatConfigManager::enable_or_reuse_worktree`.
    pub async fn enable_or_reuse_worktree(
        &self,
        chat_id: &str,
        base_branch: &str,
        branch_name: &str,
    ) -> Result<(), ConfigError> {
        // See `update_chat_config`'s matching call.
        self.lifecycle.load_chat(chat_id).await;
        if self.is_rebind_blocked(chat_id) {
            return Err(ConfigError::ChatBusy);
        }
        self.config
            .enable_or_reuse_worktree(chat_id, base_branch, branch_name)
            .await
    }

    pub async fn attach_worktree(
        &self,
        chat_id: &str,
        worktree_path: &str,
        branch_name: Option<&str>,
    ) -> Result<(), ConfigError> {
        // See `update_chat_config`'s matching call.
        self.lifecycle.load_chat(chat_id).await;
        if self.is_rebind_blocked(chat_id) {
            return Err(ConfigError::ChatBusy);
        }
        self.config
            .attach_worktree(chat_id, worktree_path, branch_name)
            .await
    }

    pub fn worktree_offers_for_chat(&self, chat_id: &str) -> Vec<WorktreeSwitchOffer> {
        self.worktree_offers.snapshot(chat_id)
    }

    pub fn dismiss_worktree_offer(
        &self,
        chat_id: &str,
        worktree_path: &str,
    ) -> Result<(), OfferError> {
        self.worktree_offers.dismiss(chat_id, worktree_path)
    }

    /// Claims the one switch slot, rebinds, then releases it. The `resolved`
    /// event comes from `on_binding_changed`, never from here.
    pub async fn accept_worktree_offer(
        &self,
        chat_id: &str,
        worktree_path: &str,
    ) -> Result<(), OfferError> {
        // See `update_chat_config`'s matching call: rebuild before
        // either the working check or the accept claim sees the cell.
        self.lifecycle.load_chat(chat_id).await;
        // The rebind restarts the CLI, which would kill a turn mid-answer and
        // lose whatever it had not written yet. The offer keeps.
        if self.is_rebind_blocked(chat_id) {
            return Err(OfferError::ChatBusy);
        }
        let (offer, _claim) = self.worktree_offers.claim_accept(chat_id, worktree_path)?;

        if tokio::fs::metadata(worktree_path).await.is_err() {
            self.worktree_offers.expire(chat_id, worktree_path);
            return Err(OfferError::Vanished);
        }

        let result = self
            .config
            .attach_worktree(chat_id, worktree_path, offer.branch_name.as_deref())
            .await;
        result.map_err(OfferError::from)
    }

    pub async fn disable_worktree(&self, chat_id: &str) -> Result<(), ConfigError> {
        // See `update_chat_config`'s matching call: without it,
        // `ChatConfigManager::disable_worktree` silently no-ops on a missing
        // cell instead of clearing the binding.
        self.lifecycle.load_chat(chat_id).await;
        if self.is_rebind_blocked(chat_id) {
            return Err(ConfigError::ChatBusy);
        }
        self.config.disable_worktree(chat_id).await
    }

    /// Fork the chat's history into a fresh worktree-backed chat. The lifecycle
    /// creates the new (active) chat; the config manager then enables the worktree
    /// on it.
    pub async fn fork_to_worktree(
        &self,
        chat_id: &str,
        base_branch: &str,
        branch_name: &str,
    ) -> Result<String, ForkError> {
        let new_chat_id = self
            .lifecycle
            .fork_to_worktree(chat_id, base_branch, branch_name)
            .await?;
        if let Err(error) = self
            .config
            .enable_worktree(&new_chat_id, base_branch, branch_name)
            .await
        {
            if let Err(cleanup) = self.discard_chat(&new_chat_id).await {
                tracing::warn!(
                    chat_id = new_chat_id,
                    error = %cleanup,
                    "failed to discard fork after worktree setup failed"
                );
            }
            return Err(error.into());
        }
        Ok(new_chat_id)
    }

    /// Remove a project and all its chats' live resources. Refuses the hidden
    /// scratch project: removing it would cascade-delete every non-project
    /// chat's row. No session starts in its chats until this returns. Every
    /// session stops before anything is torn down, so one that will not stop
    /// keeps the project and all its chats.
    pub async fn remove_project(&self, project_id: &str) -> Result<(), RemoveProjectError> {
        if project_id == mainframe_types::chat::NO_PROJECT_ID {
            return Err(RemoveProjectError::ScratchProject);
        }
        // Unfiltered `ChatsRepository::list` (via `chats_list`), so a temporary
        // chat's live state and row are torn down along with the project.
        let chats = self.shared.deps.chats_list(project_id)?;
        let chat_ids: Vec<&str> = chats.iter().map(|chat| chat.id.as_str()).collect();
        let _closing = self.lifecycle.claim_closing(&chat_ids).await;
        for chat in &chats {
            self.end_agent_calls(&chat.id).await;
            self.stop_live_chat(chat).await.map_err(|source| {
                RemoveProjectError::SessionWouldNotStop {
                    chat_id: chat.id.clone(),
                    source,
                }
            })?;
        }
        for chat in &chats {
            self.forget_live_chat(chat);
        }
        self.shared
            .deps
            .projects_remove(project_id)
            .map_err(RemoveProjectError::Store)?;
        // The rows are gone for good: clients drop what they kept for these chats.
        for chat in chats {
            self.shared.deps.attachment_delete_chat(&chat.id).await;
            self.shared
                .emit(DaemonEvent::ChatEnded { chat_id: chat.id });
        }
        info!(project_id, "project removed");
        Ok(())
    }
}
