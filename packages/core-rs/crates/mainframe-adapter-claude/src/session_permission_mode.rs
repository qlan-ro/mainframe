//! The permission mode a live session runs in: what the chat asks for, what the CLI reports.

use super::plan_guard::asks_first;
use super::unattended::Bypass;
use super::*;
use crate::session_control::Raw;

/// The held lock on the chat's own mode. Holding it keeps automatic answers out of a switch.
pub(super) type BaseMode<'a> = std::sync::MutexGuard<'a, String>;

impl ClaudeSession {
    pub(crate) fn reset_permission_report(&self, base_mode: &str, planning: bool) {
        *self.permission_report.lock_recover() = PermissionReport {
            effective: None,
            bypass: match base_mode {
                "bypassPermissions" if !planning => Bypass::Sent,
                _ => Bypass::Off,
            },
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
            self.write_base_mode(&base_mode, &cli_mode)?;
            *base_mode = cli_mode;
            return Ok(());
        }
        let (previous, answer) = self.enter_auto(self.base_permission_mode.lock_recover())?;
        let fallback = crate::events::reported_permission_mode(&json!(previous))
            .filter(|mode| !matches!(mode, PermissionMode::Auto | PermissionMode::Yolo))
            .unwrap_or(PermissionMode::Default);
        self.settle_auto(&answer.await, fallback);
        Ok(())
    }
    /// A chat that asks is guarded before its mode changes, any other is freed after.
    fn write_base_mode(&self, held: &BaseMode<'_>, cli_mode: &str) -> Result<(), AdapterError> {
        if asks_first(cli_mode) {
            self.set_plan_guard(true)?;
            return self.write_cli_permission_mode(held, cli_mode);
        }
        self.write_cli_permission_mode(held, cli_mode)?;
        // The mode has changed by now, and a guard left on only asks more often.
        if let Err(error) = self.set_plan_guard(false) {
            tracing::warn!(session_id = %self.id, %error, "plan approvals not lifted");
        }
        Ok(())
    }
    /// Claude can refuse Auto or never answer, so a process that runs everything asks first.
    fn enter_auto<'a>(
        &'a self,
        mut base: BaseMode<'_>,
    ) -> Result<(String, impl Future<Output = Raw> + Send + use<'a>), AdapterError> {
        let effective = self.permission_report.lock_recover().effective;
        if *base == "bypassPermissions" || effective == Some(PermissionMode::Yolo) {
            self.write_base_mode(&base, "default")?;
            self.permission_report.lock_recover().spawn_auto_pending = false;
        }
        let stdin = self
            .stdin_clone()
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
        let answer = self
            .control
            .send_observed(
                Some(&stdin),
                &json!({ "subtype": "set_permission_mode", "mode": "auto" }),
                SendAwaitingOpts {
                    label: "set_permission_mode".into(),
                    timeout_ms: None,
                    is_terminal: None,
                },
                Some(self.auto_answer_recorder()),
            )
            .map_err(|error| self.not_written(error))?;
        Ok((std::mem::replace(&mut *base, "auto".into()), answer))
    }
    fn settle_auto(&self, answer: &Raw, fallback: PermissionMode) {
        if !is_terminal_ctrl(answer) {
            self.permission_report
                .lock_recover()
                .effective
                .get_or_insert(fallback);
        }
    }
    fn auto_answer_recorder(&self) -> crate::session_control::ResponseCallback {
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
                None => {
                    let base = self.base_permission_mode.lock_recover();
                    self.write_cli_permission_mode(&base, "plan")
                }
            };
        }
        let (_, answer) = {
            let base = self.base_permission_mode.lock_recover();
            if *base != "auto" {
                return self.write_base_mode(&base, &base);
            }
            self.enter_auto(base)?
        };
        self.settle_auto(&answer.await, PermissionMode::Plan);
        Ok(())
    }
    pub(super) fn write_cli_permission_mode(
        &self,
        _held: &BaseMode<'_>,
        cli_mode: &str,
    ) -> Result<(), AdapterError> {
        let stdin = self
            .stdin_clone()
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
        // Held over the send, so the CLI's report can't be read before the send is recorded.
        let mut report = self.permission_report.lock_recover();
        self.control
            .send(
                Some(&stdin),
                &json!({ "subtype": "set_permission_mode", "mode": cli_mode }),
            )
            .map_err(|error| self.not_written(error))?;
        report.bypass.sent(cli_mode == "bypassPermissions");
        Ok(())
    }
}
