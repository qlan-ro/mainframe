//! The permission mode a live session runs in: what the chat asks for, what the CLI reports.

use super::plan_guard::asks_first;
use super::*;

impl ClaudeSession {
    pub(crate) fn reset_permission_report(&self, base_mode: &str, planning: bool) {
        *self.permission_report.lock_recover() = PermissionReport {
            effective: None,
            spawn_auto_pending: base_mode == "auto" && !planning,
            ..Default::default()
        };
    }

    pub(crate) fn record_permission_mode(
        &self,
        mode: Option<PermissionMode>,
        init: bool,
        sink: &dyn SessionSink,
    ) {
        let (changed, refused) = {
            let mut report = self.permission_report.lock_recover();
            let refused = init
                && std::mem::take(&mut report.spawn_auto_pending)
                && mode.is_some_and(|mode| mode != PermissionMode::Auto);
            let changed = mode.is_some_and(|mode| report.effective.replace(mode) != Some(mode));
            (changed, refused)
        };
        self.guard_auto_fallback(mode, refused);
        if mode == Some(PermissionMode::Plan) {
            self.leave_unguarded_plan(sink);
        }
        if changed || refused {
            sink.on_effective_permission_mode(refused);
        }
    }

    pub async fn set_permission_mode(&self, mode: ExecutionMode) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        if let Some(refusal) = self.mode_refusal(mode) {
            return Err(refusal);
        }
        let cli_mode = execution_mode_cli(mode).to_string();
        if mode != ExecutionMode::Auto {
            let mut base_mode = self.base_permission_mode.lock_recover();
            self.write_base_mode(&cli_mode)?;
            *base_mode = cli_mode;
            return Ok(());
        }
        let previous = std::mem::replace(
            &mut *self.base_permission_mode.lock_recover(),
            cli_mode.clone(),
        );
        let fallback = crate::events::reported_permission_mode(&json!(previous))
            .filter(|mode| *mode != PermissionMode::Auto)
            .unwrap_or(PermissionMode::Default);
        self.request_live_auto(fallback)
            .await
            .inspect_err(|_| *self.base_permission_mode.lock_recover() = previous)
    }
    /// A chat that asks is guarded before its mode changes, any other is freed after.
    fn write_base_mode(&self, cli_mode: &str) -> Result<(), AdapterError> {
        if asks_first(cli_mode) {
            self.set_plan_guard(true)?;
            return self.write_cli_permission_mode(cli_mode);
        }
        self.write_cli_permission_mode(cli_mode)?;
        // The mode has changed by now, and a guard left on only asks more often.
        if let Err(error) = self.set_plan_guard(false) {
            tracing::warn!(session_id = %self.id, %error, "plan approvals not lifted");
        }
        Ok(())
    }
    async fn request_live_auto(&self, fallback: PermissionMode) -> Result<(), AdapterError> {
        let stdin = self
            .stdin_clone()
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
        let response = self
            .control
            .send_observed(
                Some(&stdin),
                &json!({ "subtype": "set_permission_mode", "mode": "auto" }),
                SendAwaitingOpts {
                    label: "set_permission_mode".into(),
                    timeout_ms: None,
                    is_terminal: None,
                },
                Some(self.auto_answer_recorder(fallback)),
            )
            .await
            .map_err(|error| self.not_written(error))?;
        if !is_terminal_ctrl(&response) {
            self.permission_report
                .lock_recover()
                .effective
                .get_or_insert(fallback);
        }
        Ok(())
    }
    /// After a refused Auto: the CLI still runs everything, while the chat shows that it asks.
    fn leave_bypass(&self) {
        let effective = self.permission_report.lock_recover().effective;
        let plans = effective == Some(PermissionMode::Plan) && self.plan_refusal().is_none();
        let base = self.base_permission_mode.lock_recover();
        if *base != "auto" {
            return;
        }
        // Planning again from `default` keeps the CLI from returning to bypass after the plan.
        for mode in ["default"].into_iter().chain(plans.then_some("plan")) {
            if let Err(error) = self.write_cli_permission_mode(mode) {
                tracing::error!(session_id = %self.id, %error, mode, "Claude may still run everything");
            }
        }
    }
    fn auto_answer_recorder(
        &self,
        fallback: PermissionMode,
    ) -> crate::session_control::ResponseCallback {
        let weak = self.weak_self.get().cloned();
        let sink = self.permission_report.lock_recover().sink.clone();
        Box::new(move |response| {
            let Some(session) = weak.and_then(|weak| weak.upgrade()) else {
                return;
            };
            let sink = sink.and_then(|sink| sink.upgrade());
            match response
                .as_ref()
                .and_then(|value| value["subtype"].as_str())
            {
                Some("success") => session.record_permission_mode(
                    Some(PermissionMode::Auto),
                    false,
                    sink.as_deref().unwrap_or(&NullSink),
                ),
                Some("error") => {
                    session.guard_auto_fallback(None, true);
                    let effective = session.permission_report.lock_recover().effective;
                    if [Some(fallback), effective].contains(&Some(PermissionMode::Yolo)) {
                        session.leave_bypass();
                    }
                    if let Some(sink) = sink {
                        sink.on_effective_permission_mode(true);
                    }
                }
                _ => tracing::warn!("Unrecognised Claude Auto control response"),
            }
        })
    }

    pub async fn set_plan_mode(&self, on: bool) -> Result<(), AdapterError> {
        if !self.is_spawned() {
            return Err(AdapterError::NotSpawned(self.id.clone()));
        }
        if on {
            return match self.plan_refusal() {
                Some(refusal) => Err(refusal),
                None => self.write_cli_permission_mode("plan"),
            };
        }
        let mode = self.base_permission_mode.lock_recover().clone();
        if mode == "auto" {
            return self.request_live_auto(PermissionMode::Plan).await;
        }
        self.write_base_mode(&mode)
    }
    pub(super) fn write_cli_permission_mode(&self, cli_mode: &str) -> Result<(), AdapterError> {
        let stdin = self
            .stdin_clone()
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
        self.control
            .send(
                Some(&stdin),
                &json!({ "subtype": "set_permission_mode", "mode": cli_mode }),
            )
            .map_err(|error| self.not_written(error))?;
        Ok(())
    }
}
