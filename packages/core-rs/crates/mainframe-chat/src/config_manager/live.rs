use super::*;
use crate::segments::switch_rules::is_default_model;
use mainframe_types::chat::Chat;

impl ChatConfigManager {
    pub(crate) fn new(
        shared: Arc<crate::chat_manager::ChatShared>,
        lifecycle: Arc<crate::lifecycle_manager::ChatLifecycleManager>,
        worktree_offers: Arc<crate::worktree_offer::WorktreeOfferRegistry>,
    ) -> Self {
        Self {
            shared,
            lifecycle,
            worktree_offers,
            changes: KeyedMutex::default(),
        }
    }

    pub(super) fn active_chat(&self, chat_id: &str) -> Option<Arc<Mutex<ActiveChat>>> {
        let cell = self.shared.active(chat_id)?;
        self.lifecycle.touch(chat_id);
        Some(cell)
    }

    pub(crate) async fn lock_changes(&self, chat_id: &str) -> tokio::sync::OwnedMutexGuard<()> {
        self.changes.acquire(chat_id).await
    }

    pub(super) fn require_active_chat(
        &self,
        chat_id: &str,
    ) -> Result<Arc<Mutex<ActiveChat>>, ConfigError> {
        self.active_chat(chat_id)
            .ok_or_else(|| NotFound::new("Session", chat_id).into())
    }

    pub(super) async fn detach_session(
        &self,
        cell: &Arc<Mutex<ActiveChat>>,
    ) -> Result<bool, ConfigError> {
        let session = cell.lock_recover().session.clone();
        if let Some(session) = session
            && session.is_spawned()
        {
            crate::types::kill_expected(cell, session.as_ref(), false).await?;
            cell.lock_recover().session = None;
            return Ok(true);
        }
        Ok(false)
    }

    pub(super) async fn apply_live_session_settings(
        &self,
        chat_id: &str,
        cell: &Arc<Mutex<ActiveChat>>,
        session: &Arc<dyn AdapterSession>,
        changes: LiveChanges,
    ) -> Result<(), ConfigError> {
        // An async setter closure in a generic helper is unergonomic, so the
        // three settings are unrolled with identical control flow (try setter →
        // stage into updates/active.chat on Ok, warn on Err).
        let mut updates = ChatPatch::default();

        let mut error = apply_model(chat_id, cell, session, changes.model, &mut updates).await;
        if let Some(mode) = changes.permission_mode {
            match session.set_permission_mode(mode).await {
                Ok(()) => {
                    updates.permission_mode = Some(mode);
                    cell.lock_recover().chat.permission_mode = Some(mode);
                }
                Err(err) => {
                    warn!(error = ?err,
                        chat_id, "setPermissionMode rejected; not persisting permissionMode"
                    );
                    error.get_or_insert(ConfigError::Adapter(err));
                }
            }
        }
        if let Some(plan) = changes.plan_mode {
            match session.set_plan_mode(plan).await {
                Ok(()) => {
                    updates.plan_mode = Some(plan);
                    cell.lock_recover().chat.plan_mode = Some(plan);
                }
                Err(err) => {
                    warn!(error = ?err,
                        chat_id, "setPlanMode rejected; not persisting planMode"
                    );
                    error.get_or_insert(ConfigError::Adapter(err));
                }
            }
        }

        if updates == ChatPatch::default() {
            return error.map_or(Ok(()), Err);
        }
        let update = self.shared.prepare_live_update(chat_id, &updates);
        // Model switch can invalidate the live tuning (e.g. xhigh/ultracode on a model that
        // doesn't support them). Re-resolve against the new model and re-apply.
        if updates.model.is_some() {
            crate::chat_manager::shared::apply_tuning_impl(
                &self.shared.active_chats,
                &self.shared.deps,
                chat_id,
            )
            .await;
            // Last, since the CLI answers in order and measuring is slow enough to time the tuning out.
            session.refresh_context_usage();
        }
        let chat = cell.lock_recover().chat.clone();
        update.emit(chat, None);
        error.map_or(Ok(()), Err)
    }

    pub(super) async fn respawn_with_config(
        &self,
        chat_id: &str,
        cell: &Arc<Mutex<ActiveChat>>,
        changes: ConfigUpdate,
        restart: bool,
    ) -> Result<(), ConfigError> {
        let claim = if let Some(model) = changes.model.as_deref() {
            let claim = restart
                .then(|| self.claim_model_change(chat_id, cell))
                .transpose()?;
            self.check_model_restart(chat_id, cell, model)?;
            claim
        } else {
            self.lifecycle.await_starting(chat_id).await;
            None
        };
        let was_spawned = self.detach_session(cell).await?;

        let mut chat = cell.lock_recover().chat.clone();
        let mut updates = store_changes(&mut chat, changes);
        self.measure_context_against_new_model(&mut chat, &mut updates);
        let result = self.shared.prepare_update(chat_id, &updates);
        if result.is_ok() {
            cell.lock_recover().chat = chat.clone();
            if let Some(adapter_id) = &updates.adapter_id {
                self.lifecycle.notify_adapter_changed(chat_id, adapter_id);
            }
        }
        let result = result.map(|update| update.emit(chat, None));
        // start_chat waits for offload claims, including our own.
        drop(claim);
        if was_spawned && restart {
            self.lifecycle.start_chat(chat_id).await;
        }
        result.map_err(ConfigError::from)
    }

    /// No agent runs to report the new model's window, so the catalog's stands in until one does.
    fn measure_context_against_new_model(&self, chat: &mut Chat, updates: &mut ChatPatch) {
        let Some(model) = &updates.model else {
            return;
        };
        if chat.last_context_max_tokens.is_none() {
            return;
        }
        let window = self
            .shared
            .deps
            .adapter_info(&chat.adapter_id)
            .and_then(|info| info.models.into_iter().find(|m| m.id == *model))
            .and_then(|m| m.context_window)
            .and_then(|window| u64::try_from(window).ok())
            .filter(|window| *window > 0);
        if window.is_some() {
            updates.last_context_max_tokens = window;
            chat.last_context_max_tokens = window;
        }
    }
}

/// The patch that stores `changes`, which are applied to `chat` too.
fn store_changes(chat: &mut Chat, changes: ConfigUpdate) -> ChatPatch {
    let mut updates = ChatPatch::default();
    if let Some(adapter_id) = changes.adapter_id {
        updates.adapter_id = Some(adapter_id.clone());
        chat.adapter_id = adapter_id;
    }
    if let Some(model) = changes.model {
        updates.model = Some(model.clone());
        chat.model = Some(model);
    }
    if let Some(mode) = changes.permission_mode {
        updates.permission_mode = Some(mode);
        chat.permission_mode = Some(mode);
    }
    if let Some(plan) = changes.plan_mode {
        updates.plan_mode = Some(plan);
        chat.plan_mode = Some(plan);
    }
    updates
}

async fn apply_model(
    chat_id: &str,
    cell: &Arc<Mutex<ActiveChat>>,
    session: &Arc<dyn AdapterSession>,
    model: Option<String>,
    updates: &mut ChatPatch,
) -> Option<ConfigError> {
    let mut model_error = None;
    if let Some(model) = model {
        let result = if runs_cli_model(cell, &model) {
            Ok(())
        } else {
            session.set_model(model.clone()).await
        };
        match result {
            Ok(()) => {
                updates.model = Some(model.clone());
                cell.lock_recover().chat.model = Some(model);
            }
            Err(err) => {
                warn!(error = ?err, chat_id, "setModel rejected; not persisting model");
                model_error = Some(ConfigError::Adapter(err));
            }
        }
    }
    model_error
}

/// An explicit default alias for a chat that started on the CLI's own model needs no switch.
fn runs_cli_model(cell: &Mutex<ActiveChat>, model: &str) -> bool {
    let active = cell.lock_recover();
    is_default_model(Some(model)) && active.chat.model.is_none() && active.inherited_model.is_none()
}
