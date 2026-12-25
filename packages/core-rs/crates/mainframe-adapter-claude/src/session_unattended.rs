//! Allows what only Claude Code's own safety checks stop, while a chat is in Unattended.

use super::prompt::permission_line;
use super::*;
use mainframe_types::adapter::ControlRequest;

impl ClaudeSession {
    /// Whether the request was answered here. When it was not, the person has to.
    pub(crate) fn answer_safety_check(&self, details: &Value, request: &ControlRequest) -> bool {
        if !self.marks_own_asks.load(Ordering::SeqCst)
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
        let report = self.permission_report.lock_recover();
        let unattended = *base == "bypassPermissions"
            && report.sent_bypass
            && report.effective == Some(PermissionMode::Yolo);
        drop(report);
        unattended
            && self.available_stdin().is_some_and(|stdin| {
                let answer = permission_line(&allow_once(request), "allow");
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

fn allow_once(request: &ControlRequest) -> ControlResponse {
    ControlResponse {
        request_id: request.request_id.clone(),
        tool_use_id: request.tool_use_id.clone(),
        tool_name: Some(request.tool_name.clone()),
        behavior: ControlBehavior::Allow,
        updated_input: Some(request.input.clone()),
        question_answers: None,
        updated_permissions: None,
        message: None,
        execution_mode: None,
        clear_context: None,
        scope: None,
    }
}
