//! Allows what only Claude Code's own safety checks stop, while a chat is in Unattended.

use super::prompt::permission_line;
use super::*;
use mainframe_types::adapter::ControlRequest;

/// How sure Mainframe is that the CLI runs in `bypassPermissions`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) enum Bypass {
    #[default]
    Off,
    /// Sent last, but the CLI has not reported it since, or has reported another mode.
    Sent,
    Confirmed,
}

impl Bypass {
    pub(super) fn sent(&mut self, bypass: bool) {
        *self = match (bypass, *self) {
            (false, _) => Self::Off,
            (true, Self::Off) => Self::Sent,
            // The CLI may not report a mode that didn't change.
            (true, unchanged) => unchanged,
        };
    }

    fn reported(&mut self, bypass: bool) {
        *self = match (*self, bypass) {
            (Self::Off, _) => Self::Off,
            (_, true) => Self::Confirmed,
            (_, false) => Self::Sent,
        };
    }
}

impl ClaudeSession {
    /// Without these reports every safety check goes to the person.
    pub(super) fn record_reports_user_asks(&self, reports: bool, mode: Option<ExecutionMode>) {
        self.reports_user_asks.store(reports, Ordering::SeqCst);
        if !reports && mode == Some(ExecutionMode::Yolo) {
            tracing::warn!(
                session_id = %self.id,
                "Claude's safety checks will still ask in Unattended. Its version is unknown or older than 2.1.345"
            );
        }
    }

    /// Reads the mode of an `init` or `status` event. Only a `status` may leave it out.
    pub(crate) fn note_reported_bypass(&self, event: &Value) {
        let mode = event.get("permissionMode");
        if mode.is_some() || event["subtype"] == "init" {
            let bypass = mode.is_some_and(|mode| mode == "bypassPermissions");
            self.permission_report
                .lock_recover()
                .bypass
                .reported(bypass);
        }
    }

    /// Whether the request was answered here. When it was not, the person has to.
    pub(crate) fn answer_safety_check(&self, details: &Value, request: &ControlRequest) -> bool {
        if !self.reports_user_asks.load(Ordering::SeqCst)
            || matches!(
                request.tool_name.as_str(),
                "" | "AskUserQuestion" | "ExitPlanMode"
            )
            || !is_only_a_safety_check(details)
            || !self.allow_once_if_unattended(request)
        {
            return false;
        }
        tracing::info!(
            session_id = %self.id,
            tool_name = %request.tool_name,
            reason_type = details["decision_reason_type"].as_str(),
            reason_code = details["decision_reason_code"].as_str(),
            agent_id = details["agent_id"].as_str(),
            "allowed a safety check in Unattended"
        );
        true
    }

    fn allow_once_if_unattended(&self, request: &ControlRequest) -> bool {
        // Held over the write, so the answer can't follow a switch to another mode.
        let base = self.base_permission_mode.lock_recover();
        let bypass = self.permission_report.lock_recover().bypass;
        if *base != "bypassPermissions" || bypass != Bypass::Confirmed {
            return false;
        }
        let allow = json!({
            "behavior": "allow",
            "toolUseID": request.tool_use_id,
            "updatedInput": request.input,
        });
        self.available_stdin().is_some_and(|stdin| {
            let answer = permission_line(&request.request_id, allow);
            self.queue_stdin(&stdin, answer).is_ok()
        })
    }
}

/// Nothing the person or their organisation set asked too.
fn is_only_a_safety_check(details: &Value) -> bool {
    let unset = |field: &str| matches!(details[field], Value::Null | Value::Bool(false));
    details["decision_reason_type"] == "safetyCheck"
        && details["matched_ask_rule"].is_null()
        && unset("hook_asked")
        && unset("requires_user_interaction")
        && (details["decision_reason_code"].is_null()
            || details["decision_reason_code"] == "wide_removal")
}
