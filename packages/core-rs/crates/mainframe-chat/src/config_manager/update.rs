use super::*;
use crate::segments::switch_rules::{SwitchError, is_default_model};
use mainframe_runtime::sync::FlightClaim;
use mainframe_types::chat::Chat;

type ConfigChanges = (
    Option<ConfigUpdate>,
    Option<Arc<dyn AdapterSession>>,
    String,
    bool,
);

#[derive(PartialEq)]
enum ModelRestart {
    Endpoint,
    ContextWindow,
}

fn model_restart(
    session: &dyn AdapterSession,
    stored: Option<&str>,
    requested: &str,
) -> Option<ModelRestart> {
    // An inherited model can run on a proxy even when the chat has no saved model.
    let running = session.effort().model;
    let current = running.as_deref().or(stored).and_then(model_endpoint);
    let target = model_endpoint(requested);
    if current != target {
        return Some(ModelRestart::Endpoint);
    }
    if !session.model_requires_restart(requested) {
        return None;
    }
    Some(if target.is_some() {
        ModelRestart::ContextWindow
    } else {
        ModelRestart::Endpoint
    })
}

impl ChatConfigManager {
    pub async fn update_chat_config(
        &self,
        chat_id: &str,
        adapter_id: Option<String>,
        model: Option<String>,
        permission_mode: Option<ExecutionMode>,
        plan_mode: Option<bool>,
    ) -> Result<(), ConfigError> {
        let _change = self.changes.acquire(chat_id).await;
        let cell = self.require_active_chat(chat_id)?;
        self.apply_changes(
            chat_id,
            &cell,
            ConfigUpdate {
                adapter_id,
                model,
                permission_mode,
                plan_mode,
            },
            true,
        )
        .await
    }

    pub(crate) async fn update_checked<F>(
        &self,
        chat_id: &str,
        changes: ConfigUpdate,
        guard: &F,
    ) -> Result<(), ConfigError>
    where
        F: Fn(&Chat) -> Result<(), ConfigError> + Send + Sync,
    {
        let _change = self.changes.acquire(chat_id).await;
        let cell = self.require_active_chat(chat_id)?;
        let _claim = self
            .try_claim_idle_config(chat_id, &cell)
            .ok_or(ConfigError::ChatBusy)?;
        if self.has_queued_messages(chat_id) {
            return Err(ConfigError::ChatBusy);
        }
        let current = cell.lock_recover().chat.clone();
        guard(&current)?;
        // Respawning waits for this claim; the next send starts the updated session.
        self.apply_changes(chat_id, &cell, changes, false).await
    }

    pub(super) fn claim_model_change(
        &self,
        chat_id: &str,
        cell: &Mutex<ActiveChat>,
    ) -> Result<FlightClaim, ConfigError> {
        self.try_claim_idle_config(chat_id, cell)
            .ok_or_else(|| ConfigError::Refused(SwitchError::TurnInFlight.to_string()))
    }

    pub(super) fn check_model_restart(
        &self,
        chat_id: &str,
        cell: &Mutex<ActiveChat>,
        requested: &str,
    ) -> Result<(), ConfigError> {
        // A start may have finished since config_changes read the session.
        let (session, stored, ephemeral) = {
            let active = cell.lock_recover();
            (
                active.session.clone(),
                active.chat.model.clone(),
                crate::no_persistence::has_ephemeral_context(&active.chat),
            )
        };
        let Some(session) = session.filter(|s| s.is_spawned()) else {
            return Ok(());
        };
        if ephemeral
            && model_restart(session.as_ref(), stored.as_deref(), requested)
                == Some(ModelRestart::ContextWindow)
        {
            return Err(ConfigError::Refused(
                "Switching models would lose this temporary chat's context. Start a new chat to use that model.".into(),
            ));
        }
        if self.has_queued_messages(chat_id) {
            return Err(ConfigError::Refused(
                "Send or cancel queued messages before switching models".into(),
            ));
        }
        Ok(())
    }

    fn has_queued_messages(&self, chat_id: &str) -> bool {
        self.shared
            .queued_refs
            .lock_recover()
            .iter()
            .any(|message| message.chat_id == chat_id)
    }

    fn try_claim_idle_config(
        &self,
        chat_id: &str,
        cell: &Mutex<ActiveChat>,
    ) -> Option<FlightClaim> {
        let claim = self.lifecycle.try_claim_offload(chat_id)?;
        let working = crate::chat_manager::shared::is_working(&cell.lock_recover().chat);
        if working || self.shared.permissions.lock_recover().has_pending(chat_id) {
            return None;
        }
        Some(claim)
    }

    async fn apply_changes(
        &self,
        chat_id: &str,
        cell: &Arc<Mutex<ActiveChat>>,
        changes: ConfigUpdate,
        restart: bool,
    ) -> Result<(), ConfigError> {
        if changes.model.is_some() {
            self.lifecycle.await_starting(chat_id).await;
        }
        let inherited = self.inherited_model(cell, changes.model.as_deref()).await;
        let (changes, session, cur_adapter, model_requires_restart) =
            self.config_changes(chat_id, cell, changes, inherited.as_deref())?;
        let Some(changes) = changes else {
            return Ok(());
        };
        let session_spawned = session.as_ref().is_some_and(|s| s.is_spawned());
        if session_spawned && changes.adapter_id.is_none() && !model_requires_restart {
            // `session_spawned` implies `Some`; the `if let` avoids an Option unwrap.
            if let Some(session) = session {
                return self
                    .apply_live_session_settings(
                        chat_id,
                        cell,
                        &session,
                        LiveChanges {
                            model: changes.model,
                            permission_mode: changes.permission_mode,
                            plan_mode: changes.plan_mode,
                        },
                    )
                    .await;
            }
            return Ok(());
        }

        let name = self.shared.deps.adapter_fork_info(&cur_adapter).name;
        let live = self.shared.deps.tracker_list_live(chat_id).len();
        if let Some(refusal) = respawn_refusal(session_spawned, live, &name) {
            return Err(ConfigError::Refused(refusal));
        }
        self.respawn_with_config(chat_id, cell, changes, restart)
            .await
    }
    /// The provider's named default a chat with no stored model runs on, read
    /// only when the request names the default alias.
    async fn inherited_model(
        &self,
        cell: &Mutex<ActiveChat>,
        requested: Option<&str>,
    ) -> Option<String> {
        let adapter_id = {
            let active = cell.lock_recover();
            let asks_default = requested.is_some_and(|m| is_default_model(Some(m)));
            (asks_default && active.chat.model.is_none()).then(|| active.chat.adapter_id.clone())
        }?;
        self.lifecycle.default_model_for(&adapter_id).await
    }

    fn config_changes(
        &self,
        chat_id: &str,
        cell: &Arc<Mutex<ActiveChat>>,
        changes: ConfigUpdate,
        inherited: Option<&str>,
    ) -> Result<ConfigChanges, ConfigError> {
        let ConfigUpdate {
            adapter_id,
            model,
            permission_mode,
            plan_mode,
        } = changes;
        let (current, session) = {
            let guard = cell.lock_recover();
            (guard.chat.clone(), guard.session.clone())
        };

        self.validate_adapter_change(chat_id, &current, adapter_id.as_deref())?;

        let adapter_changed = adapter_id
            .as_ref()
            .is_some_and(|a| *a != current.adapter_id);
        let model_changed = model_changed(current.model.as_deref(), model.as_deref(), inherited);
        let mode_changed = permission_mode.is_some_and(|pm| {
            current.permission_mode != Some(pm)
                || (pm == ExecutionMode::Auto
                    && current.adapter_id == "claude"
                    && session.as_ref().is_some_and(|session| session.is_spawned()))
        });
        let plan_mode_changed =
            plan_mode.is_some_and(|pm| pm != current.plan_mode.unwrap_or(false));
        if !adapter_changed && !model_changed && !mode_changed && !plan_mode_changed {
            return Ok((None, session, current.adapter_id, false));
        }

        let model_requires_restart = model_changed
            && session
                .as_deref()
                .zip(model.as_deref())
                .is_some_and(|(session, model)| {
                    model_restart(session, current.model.as_deref(), model).is_some()
                });

        Ok((
            Some(ConfigUpdate {
                adapter_id: if adapter_changed { adapter_id } else { None },
                model: if model_changed { model } else { None },
                permission_mode: if mode_changed { permission_mode } else { None },
                plan_mode: if plan_mode_changed { plan_mode } else { None },
            }),
            session,
            current.adapter_id,
            model_requires_restart,
        ))
    }
    fn validate_adapter_change(
        &self,
        chat_id: &str,
        current: &Chat,
        adapter_id: Option<&str>,
    ) -> Result<(), ConfigError> {
        if let Some(new_adapter) = adapter_id
            && new_adapter != current.adapter_id
            && (current.vendor_session_id.is_some()
                || self
                    .shared
                    .deps
                    .segment_store()
                    .is_some_and(|s| s.has_native_id(chat_id)))
        {
            return Err(ConfigError::Refused(
                "Use switch-provider to change this chat's provider".to_string(),
            ));
        }

        Ok(())
    }
}
