use super::*;
use mainframe_services::settings::{normalize_saved_default_model, read_setting};
use tracing::info;
impl ChatLifecycleManager {
    pub async fn create_chat(
        &self,
        mut new_chat: NewChat,
        worktree_path: Option<&str>,
        branch_name: Option<&str>,
    ) -> Result<Chat, LifecycleError> {
        let project_id = new_chat.project_id.clone();
        let adapter_id = new_chat.adapter_id.clone();
        if new_chat.permission_mode.as_deref() == Some(ExecutionMode::Yolo.as_str())
            && self
                .shared
                .deps
                .adapter_capabilities(&adapter_id)
                .no_unattended
        {
            new_chat.permission_mode = Some(ExecutionMode::Default.as_str().into());
        }
        let mut chat = self.shared.deps.chats_create(&new_chat)?;
        if let Some(wt) = worktree_path {
            let branch = branch_name.map(str::to_string);
            self.shared.deps.chats_update(
                &chat.id,
                &ChatPatch {
                    worktree_path: Some(Some(wt.to_string())),
                    branch_name: Some(branch.clone()),
                    ..Default::default()
                },
            )?;
            chat.worktree_path = Some(wt.to_string());
            chat.branch_name = branch;
        }
        info!(
            chat_id = chat.id,
            project_id = project_id.as_str(),
            adapter_id = adapter_id.as_str(),
            worktree_path,
            "chat created"
        );
        self.shared.active_chats.insert(
            chat.id.clone(),
            Arc::new(Mutex::new(ActiveChat::new(chat.clone(), None))),
        );
        self.shared.messages.lock_recover().pin(&chat.id);
        self.shared.emit(DaemonEvent::ChatCreated {
            chat: chat.clone(),
            source: None,
        });
        Ok(chat)
    }

    pub async fn create_chat_with_defaults(
        &self,
        mut new_chat: NewChat,
        worktree_path: Option<&str>,
        branch_name: Option<&str>,
    ) -> Result<Chat, LifecycleError> {
        let adapter_id = new_chat.adapter_id.clone();
        let mut effective_plan_mode = false;

        if new_chat.model.is_none() || new_chat.permission_mode.is_none() || !effective_plan_mode {
            let default_model = self.provider_setting(&adapter_id, "defaultModel").await;
            let default_mode = self.provider_setting(&adapter_id, "defaultMode").await;
            let default_plan_mode = self.provider_setting(&adapter_id, "defaultPlanMode").await;

            if new_chat.model.is_none()
                && let Some(m) = default_model
            {
                new_chat.model = normalize_saved_default_model(Some(&m));
            }
            if new_chat.permission_mode.is_none()
                && let Some(m) = default_mode
            {
                new_chat.permission_mode = Some(m);
            }
            if default_plan_mode.as_deref() == Some("true") {
                effective_plan_mode = true;
            }
        }

        let mut chat = self
            .create_chat(new_chat, worktree_path, branch_name)
            .await?;
        if effective_plan_mode {
            chat.plan_mode = Some(true);
            self.shared.deps.chats_update(
                &chat.id,
                &ChatPatch {
                    plan_mode: Some(true),
                    ..Default::default()
                },
            )?;
        }
        Ok(chat)
    }

    /// One `provider.<adapter>.<field>` setting; `None` when unset or unreadable.
    pub(super) async fn provider_setting(&self, adapter_id: &str, field: &str) -> Option<String> {
        read_setting(
            self.shared.deps.settings(),
            "provider",
            &format!("{adapter_id}.{field}"),
        )
        .await
    }

    pub(super) async fn default_model_for(&self, adapter_id: &str) -> Option<String> {
        let saved = self.provider_setting(adapter_id, "defaultModel").await;
        normalize_saved_default_model(saved.as_deref()).filter(|model| model != "default")
    }
}
