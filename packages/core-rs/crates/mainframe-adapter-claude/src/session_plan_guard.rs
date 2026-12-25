//! Keeps the approvals of an Interactive or Auto-Edits chat while Claude plans. The CLI
//! plans under auto-mode rules unless `useAutoModeDuringPlan` is off. An older CLI also
//! skips approvals in plan mode whenever bypass was made available at launch.

use super::controls::{control_failure, is_control_error};
use super::*;
use crate::cli_capabilities::CliCapabilities;

const UNATTENDED_REFUSED: &str = "This version of Claude Code can't switch a running session to Unattended safely. Update Claude Code and start the session again, or start a new session in Unattended.";
const PLAN_REFUSED: &str = "This session started in Unattended, so this version of Claude Code would run commands without asking while it plans. Start the session again before you turn on plan mode, or update Claude Code.";
const GUARD_REFUSED: &str = "Claude Code wouldn't keep asking for approval while it plans, so plan mode is off in this session. Update Claude Code and start the session again.";

/// What `--allow-dangerously-skip-permissions` means for a process, fixed when it starts.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum LaunchBypass {
    /// Passed, and plan mode still asks.
    #[default]
    Harmless,
    /// Passed, and plan mode stops asking because of it.
    SkipsPlanApprovals,
    Missing,
}

impl LaunchBypass {
    pub(super) fn of(mode: Option<ExecutionMode>, cli: CliCapabilities) -> Self {
        if cli.plan_ignores_bypass {
            Self::Harmless
        } else if mode == Some(ExecutionMode::Yolo) {
            Self::SkipsPlanApprovals
        } else {
            Self::Missing
        }
    }
}

#[derive(Default)]
pub(crate) struct PlanGuard {
    on: bool,
    /// The CLI rejected it for a chat that asks, and has not accepted it since.
    refused: bool,
    bypass: LaunchBypass,
}

pub(super) fn asks_first(cli_mode: &str) -> bool {
    matches!(cli_mode, "default" | "acceptEdits")
}

/// Whether the answer moves the CLI into a mode that asks.
pub(super) fn grants_asking_mode(response: &ControlResponse) -> bool {
    use mainframe_types::adapter::ControlUpdate::SetMode;
    let mut updates = response.updated_permissions.iter().flatten();
    response.behavior == ControlBehavior::Allow
        && updates.any(|update| {
            matches!(
                update,
                SetMode {
                    mode: PermissionMode::Default | PermissionMode::AcceptEdits,
                    ..
                }
            )
        })
}

/// Whether the answer moves the CLI into another mode. It can't grant `bypassPermissions`.
pub(super) fn grants_mode(response: &ControlResponse) -> bool {
    use mainframe_types::adapter::ControlUpdate::SetMode;
    let mut updates = response.updated_permissions.iter().flatten();
    response.behavior == ControlBehavior::Allow
        && updates.any(|update| matches!(update, SetMode { .. }) && update.grantable())
}

impl ClaudeSession {
    pub(super) fn reset_plan_guard(&self, bypass: LaunchBypass) {
        *self.plan_guard.lock_recover() = PlanGuard {
            bypass,
            ..PlanGuard::default()
        };
    }

    /// The first line a new process reads. An error means the spawn must not go on.
    pub(super) fn guard_new_process(&self) -> Result<(), AdapterError> {
        if !asks_first(&self.base_permission_mode.lock_recover()) {
            return Ok(());
        }
        self.set_plan_guard(true)
            .inspect_err(|_| *self.stdin_tx.lock_recover() = None)
    }

    pub(super) fn set_plan_guard(&self, on: bool) -> Result<(), AdapterError> {
        let mut guard = self.plan_guard.lock_recover();
        guard.refused &= on;
        if guard.on == on {
            return Ok(());
        }
        let stdin = self
            .stdin_clone()
            .ok_or_else(|| AdapterError::NotSpawned(self.id.clone()))?;
        // `null` returns the choice to the person's own settings.
        let during_plan = if on { json!(false) } else { Value::Null };
        self.control
            .send_with_callback(
                Some(&stdin),
                &json!({
                    "subtype": "apply_flag_settings",
                    "settings": { "useAutoModeDuringPlan": during_plan },
                }),
                Box::new(is_terminal_ctrl),
                self.guard_answer_recorder(on),
            )
            .map_err(|error| self.not_written(error))?;
        guard.on = on;
        Ok(())
    }

    fn guard_answer_recorder(&self, on: bool) -> crate::session_control::ResponseCallback {
        let weak = self.weak_self.get().cloned();
        Box::new(move |raw| {
            let Some(session) = weak.and_then(|weak| weak.upgrade()) else {
                return;
            };
            if !is_control_error(raw) {
                let mut guard = session.plan_guard.lock_recover();
                guard.refused &= guard.on != on;
                return;
            }
            let error = control_failure(raw.as_ref(), "apply_flag_settings");
            tracing::error!(session_id = %session.id, %error, on, "Claude refused the plan approval setting");
            session.record_guard_refusal(on);
        })
    }

    fn record_guard_refusal(&self, on: bool) {
        let mut guard = self.plan_guard.lock_recover();
        if guard.on != on {
            return;
        }
        guard.on = !on;
        guard.refused = on;
        drop(guard);
        if !on {
            return;
        }
        let report = self.permission_report.lock_recover();
        let sink = report.sink.as_ref().and_then(Weak::upgrade);
        drop(report);
        self.leave_unguarded_plan(sink.as_deref().unwrap_or(&NullSink));
    }

    /// Takes the CLI out of a plan that would run commands without asking.
    pub(super) fn leave_unguarded_plan(&self, sink: &dyn SessionSink) {
        let Some(refusal) = self.plan_refusal() else {
            return;
        };
        let base = self.base_permission_mode.lock_recover();
        let mode = if asks_first(&base) {
            base.as_str()
        } else {
            "default"
        };
        if let Err(error) = self.write_cli_permission_mode(mode) {
            tracing::error!(session_id = %self.id, %error, mode, "Claude may plan without asking");
        }
        drop(base);
        sink.on_cli_message(&refusal.to_string());
    }

    /// A chat set to Auto is guarded while the CLI runs it in a mode that asks.
    pub(super) fn guard_auto_fallback(&self, reported: Option<PermissionMode>, refused: bool) {
        let on = match reported {
            _ if refused => true,
            Some(PermissionMode::Default | PermissionMode::AcceptEdits) => true,
            Some(PermissionMode::Auto) => false,
            _ => return,
        };
        let base = self.base_permission_mode.lock_recover();
        if *base == "auto"
            && let Err(error) = self.set_plan_guard(on)
        {
            tracing::error!(%error, on, "plan approval setting not written");
        }
    }

    pub(super) fn auto_is_turned_down(&self) -> bool {
        let auto = *self.base_permission_mode.lock_recover() == "auto";
        let guard = self.plan_guard.lock_recover();
        auto && (guard.on || guard.refused)
    }

    pub(super) fn mode_refusal(&self, mode: ExecutionMode) -> Option<AdapterError> {
        let missing = self.plan_guard.lock_recover().bypass == LaunchBypass::Missing;
        (mode == ExecutionMode::Yolo && missing)
            .then_some(AdapterError::Unavailable(UNATTENDED_REFUSED))
    }

    pub(super) fn plan_refusal(&self) -> Option<AdapterError> {
        let unattended = *self.base_permission_mode.lock_recover() == "bypassPermissions";
        let guard = self.plan_guard.lock_recover();
        let skips = guard.bypass == LaunchBypass::SkipsPlanApprovals;
        if skips && (guard.on || !unattended) {
            return Some(AdapterError::Unavailable(PLAN_REFUSED));
        }
        guard
            .refused
            .then_some(AdapterError::Unavailable(GUARD_REFUSED))
    }
}
