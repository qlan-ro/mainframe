use super::*;
use mainframe_services::workspace::AgreedLoss;

impl ChatConfigManager {
    pub async fn attach_worktree(
        &self,
        chat_id: &str,
        worktree_path: &str,
        branch_name: Option<&str>,
    ) -> Result<(), ConfigError> {
        let cell = self.require_active_chat(chat_id)?;
        let chat = cell.lock_recover().chat.clone();
        if chat.worktree_path.as_deref() == Some(worktree_path) {
            return Ok(());
        }
        let branch_name = branch_name.map(str::to_string);

        if let Some(session_id) = &chat.vendor_session_id {
            let project = self
                .shared
                .deps
                .chat_project_path(&chat)
                .ok_or_else(|| NotFound::unnamed("Project"))?;
            return self
                .rebind_live_session(
                    &cell,
                    chat_id,
                    LiveRebind {
                        project_id: &chat.project_id,
                        old_dir: effective_dir(chat.worktree_path.as_deref(), &project),
                        old_worktree: chat.worktree_path.as_deref(),
                        active: ActiveSession {
                            adapter_id: &chat.adapter_id,
                            session_id: Some(session_id),
                        },
                        worktree_path: worktree_path.to_string(),
                        branch_name,
                        base_branch: None,
                    },
                )
                .await;
        }

        // Pre-session path
        self.detach_session(&cell).await?;
        self.apply_worktree_update(
            &cell,
            chat_id,
            Some(worktree_path.to_string()),
            branch_name,
            None,
            None,
        )?;
        self.move_side_chat(chat_id).await;
        Ok(())
    }

    pub async fn disable_worktree(&self, chat_id: &str) -> Result<(), ConfigError> {
        let Some(cell) = self.active_chat(chat_id) else {
            return Ok(());
        };
        let (worktree_path, has_vendor_session, project_id, branch_name) = {
            let guard = cell.lock_recover();
            (
                guard.chat.worktree_path.clone(),
                guard.chat.vendor_session_id.is_some(),
                guard.chat.project_id.clone(),
                guard.chat.branch_name.clone(),
            )
        };
        let Some(worktree_path) = worktree_path else {
            return Ok(());
        };
        if has_vendor_session
            || self
                .shared
                .deps
                .segment_store()
                .is_some_and(|s| s.has_native_id(chat_id))
        {
            return Err(ConfigError::Refused(
                "Cannot disable worktree after session has started".to_string(),
            ));
        }

        self.detach_session(&cell).await?;

        if let Some(fut) = self
            .shared
            .deps
            .stop_launch_processes(&project_id, &worktree_path)
        {
            fut.await;
        }

        self.apply_worktree_update(&cell, chat_id, None, None, None, None)?;
        self.move_side_chat(chat_id).await;
        self.remove_disabled_worktree(chat_id, project_id, worktree_path, branch_name)
            .await;
        Ok(())
    }

    async fn remove_disabled_worktree(
        &self,
        chat_id: &str,
        project_id: String,
        worktree_path: String,
        branch_name: Option<String>,
    ) {
        let shared = self.shared.clone();
        let cleanup = tokio::spawn({
            let chat_id = chat_id.to_owned();
            async move {
                if let Some(project) = shared.deps.projects_get_path(&project_id) {
                    let (path, branch) = (&worktree_path, branch_name.as_deref());
                    // Nobody was asked, so a file that is nowhere else keeps it.
                    let agreed = AgreedLoss::default();
                    shared
                        .remove_unshared_worktree(&chat_id, &project, path, branch, &agreed)
                        .await;
                }
            }
        });
        if let Err(error) = cleanup.await {
            tracing::warn!(chat_id, %error, "worktree cleanup task failed");
        }
    }
}
