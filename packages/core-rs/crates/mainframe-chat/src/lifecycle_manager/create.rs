use super::*;
use mainframe_services::settings::{normalize_saved_default_model, read_setting};
use mainframe_types::private_fork::{NewPrivateFork, PrivateForkOutcome};
use mainframe_types::settings::ExecutionMode;
use tracing::info;
impl ChatLifecycleManager {
    pub async fn create_chat(
        &self,
        new_chat: NewChat,
        worktree_path: Option<&str>,
        branch_name: Option<&str>,
    ) -> Result<Chat, LifecycleError> {
        let project_id = new_chat.project_id.clone();
        let adapter_id = new_chat.adapter_id.clone();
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
        self.shared.messages.lock_recover().pin(&chat.id);
        self.register_created(&chat);
        Ok(chat)
    }

    fn register_created(&self, chat: &Chat) {
        self.shared.active_chats.insert(
            chat.id.clone(),
            Arc::new(Mutex::new(ActiveChat::new(chat.clone(), None))),
        );
        self.shared.emit(DaemonEvent::ChatCreated {
            chat: chat.clone(),
            source: None,
        });
    }

    pub async fn create_chat_with_defaults(
        &self,
        new_chat: NewChat,
        worktree_path: Option<&str>,
        branch_name: Option<&str>,
    ) -> Result<Chat, LifecycleError> {
        let (new_chat, plan_mode) = self.with_defaults(new_chat).await;
        let mut chat = self
            .create_chat(new_chat, worktree_path, branch_name)
            .await?;
        if plan_mode {
            self.start_in_plan_mode(&mut chat)?;
        }
        Ok(chat)
    }

    /// A private fork under the provider's defaults, except where a moved chat
    /// brings its own settings. Its history is the imported snapshot, so its
    /// message cache is left to load it.
    pub async fn create_private_fork(
        &self,
        new_chat: NewChat,
        fork: &NewPrivateFork,
    ) -> Result<PrivateForkOutcome, LifecycleError> {
        let (new_chat, plan_mode) = self.with_defaults(new_chat).await;
        let mut outcome = self
            .shared
            .deps
            .chats_create_private_fork(&new_chat, fork)?;
        if outcome.created {
            let moved = fork.continuation.as_ref();
            let brings_settings = moved.is_some_and(|to| to.state.is_some());
            if plan_mode && !brings_settings {
                self.start_in_plan_mode(&mut outcome.chat)?;
            }
            info!(chat_id = outcome.chat.id, "private fork created");
            self.register_created(&outcome.chat);
        }
        Ok(outcome)
    }

    fn start_in_plan_mode(&self, chat: &mut Chat) -> Result<(), LifecycleError> {
        chat.plan_mode = Some(true);
        self.shared.deps.chats_update(
            &chat.id,
            &ChatPatch {
                plan_mode: Some(true),
                ..Default::default()
            },
        )?;
        Ok(())
    }

    /// Fills unset model and mode from the provider's saved defaults, and
    /// replaces an Auto the provider lacks. The flag says whether new chats
    /// start in plan mode.
    async fn with_defaults(&self, mut new_chat: NewChat) -> (NewChat, bool) {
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
        if new_chat.permission_mode.as_deref() == Some(ExecutionMode::Auto.as_str()) {
            let able = self.shared.deps.adapter_capabilities(&adapter_id);
            let mode = able.mode_or_interactive(ExecutionMode::Auto);
            new_chat.permission_mode = Some(mode.as_str().to_owned());
        }

        (new_chat, effective_plan_mode)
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
