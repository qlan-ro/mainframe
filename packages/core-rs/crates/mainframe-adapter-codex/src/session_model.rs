use mainframe_adapter_api::AdapterError;
use mainframe_types::model_choice::SessionEffort;
use mainframe_types::settings::{ExecutionMode, PermissionMode};
use mainframe_types::sync::LockExt as _;
use serde_json::json;

use super::{CodexSession, PendingConfig};
use crate::session_state::TurnMode;
use crate::turn_model::non_empty;

pub(super) fn explicit_model(model: Option<&str>) -> Option<String> {
    non_empty(model)
        .filter(|model| *model != "default")
        .map(str::to_owned)
}

impl PendingConfig {
    pub(super) fn turn_mode(&self) -> TurnMode {
        TurnMode {
            permissions: self.permission_mode,
            plans: self.plan_mode,
        }
    }
}

impl CodexSession {
    pub(super) async fn configured_cli_model(&self) -> Result<String, AdapterError> {
        let executable = self.executable().await;
        crate::effective_model::probe(&executable, self.resolved_path.as_str(), &self.project_path)
            .await
            .ok_or(AdapterError::Unavailable(
                "Could not resolve the configured Codex model",
            ))
    }

    pub(super) async fn model_for_turn(
        &self,
        model: Option<String>,
    ) -> Result<Option<String>, AdapterError> {
        let needs_resume = (self.resume_thread_id.is_some() || self.fork_source.is_some())
            && self.state.lock_recover().thread_id.is_none();
        if model.is_none() && needs_resume {
            let model = self.configured_cli_model().await?;
            self.config.lock_recover().model = Some(model.clone());
            return Ok(Some(model));
        }
        Ok(model)
    }

    /// Codex fixes a turn's permissions when it starts, so a change made while one runs
    /// counts from the next. Other permissions than the requested ones matter more than a plan.
    pub(super) fn running_mode(&self) -> Option<PermissionMode> {
        let running = (*self.turn_mode.lock_recover())?;
        let requested = self.config.lock_recover().turn_mode();
        if running == requested {
            return None;
        }
        Some(match running.permissions {
            same if running.plans && same == requested.permissions => PermissionMode::Plan,
            ExecutionMode::Default => PermissionMode::Default,
            ExecutionMode::AcceptEdits => PermissionMode::AcceptEdits,
            ExecutionMode::Auto => PermissionMode::Auto,
            ExecutionMode::Yolo => PermissionMode::Yolo,
        })
    }

    pub(super) fn read_effort(&self) -> SessionEffort {
        let live = mainframe_adapter_api::AdapterSession::is_spawned(self);
        let PendingConfig { model, tuning, .. } = self.config.lock_recover().clone();
        let accepted = self.accepted.lock_recover();
        SessionEffort {
            model: model.or_else(|| accepted.model.clone()),
            applied: accepted.effort,
            next: tuning.filter(|_| live).map(|t| t.effort),
        }
    }

    pub(super) async fn read_effective_model(&self) -> Option<String> {
        let client = self.client.lock_recover().clone()?;
        let thread = self.state.lock_recover().thread_id.clone()?;
        match client
            .request(
                "thread/read",
                Some(json!({"threadId": thread, "includeTurns": false})),
            )
            .await
        {
            Ok(result) => non_empty(result["thread"]["model"].as_str()).map(str::to_owned),
            Err(error) => {
                tracing::warn!(%error, "could not read the current Codex model");
                None
            }
        }
    }
}
