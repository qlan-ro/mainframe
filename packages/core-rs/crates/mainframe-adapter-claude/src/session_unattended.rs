//! Answers what only Claude Code's own safety checks stop, while a chat is in Unattended.

use super::prompt::permission_line;
use super::*;
use mainframe_types::adapter::ControlRequest;

#[path = "session_unattended_deletes.rs"]
mod deletes;

/// The tools whose input is a shell `command`.
const SHELL_TOOLS: [&str; 3] = ["Bash", "Monitor", "PowerShell"];
const REFUSAL: &str = "Mainframe did not run this. It contains a delete, and Mainframe can't tell that it is safe. Nothing was changed. Write the delete again as a separate command with full, literal paths, on one line, without variables, wildcards, loops, links, comments or redirects. If the path is outside the project and temp folders, or is the project folder itself, any .git, or a git checkout or worktree, ask the person to delete it. If the command only mentions a delete, write that text with a file tool or leave it out.";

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
        let Some(behavior) = self.behavior_for(details, request) else {
            return false;
        };
        if !self.answer_if_unattended(behavior, request) {
            return false;
        }
        tracing::info!(
            session_id = %self.id,
            tool_name = %request.tool_name,
            reason_type = details["decision_reason_type"].as_str(),
            reason_code = details["decision_reason_code"].as_str(),
            agent_id = details["agent_id"].as_str(),
            ?behavior,
            "answered a safety check in Unattended"
        );
        true
    }

    /// `None` leaves the request to the person.
    fn behavior_for(&self, details: &Value, request: &ControlRequest) -> Option<ControlBehavior> {
        let tool = request.tool_name.as_str();
        if matches!(tool, "" | "AskUserQuestion" | "ExitPlanMode") || something_else_asked(details)
        {
            return None;
        }
        let shell = SHELL_TOOLS.contains(&tool);
        let flagged = flags_a_delete(details);
        match details["decision_reason_type"].as_str()? {
            "safetyCheck" if !shell => Some(ControlBehavior::Allow),
            "safetyCheck" => {
                let command = request.input.get("command").and_then(Value::as_str);
                let places = deletes::Places::of_chat(&self.project_path);
                let may_run = command.is_some_and(|text| deletes::may_run(text, flagged, &places));
                Some(if may_run {
                    ControlBehavior::Allow
                } else {
                    ControlBehavior::Deny
                })
            }
            // This type can hide the person's ask rule, which the rewritten delete raises again.
            "subcommandResults" if shell && flagged => Some(ControlBehavior::Deny),
            _ => None,
        }
    }

    fn answer_if_unattended(&self, behavior: ControlBehavior, request: &ControlRequest) -> bool {
        // Held over the write, so the answer can't follow a switch to another mode.
        let base = self.base_permission_mode.lock_recover();
        let bypass = self.permission_report.lock_recover().bypass;
        if *base != "bypassPermissions" || bypass != Bypass::Confirmed {
            return false;
        }
        if !self.reports_user_asks.load(Ordering::SeqCst) {
            tracing::warn!(
                session_id = %self.id,
                "Claude's safety checks still ask in Unattended. Its version is unknown or older than 2.1.345"
            );
            return false;
        }
        let answer = if behavior == ControlBehavior::Allow {
            json!({
                "behavior": "allow",
                "toolUseID": request.tool_use_id,
                "updatedInput": request.input,
            })
        } else {
            json!({
                "behavior": "deny",
                "toolUseID": request.tool_use_id,
                "message": REFUSAL,
            })
        };
        self.available_stdin().is_some_and(|stdin| {
            let answer = permission_line(&request.request_id, answer);
            self.queue_stdin(&stdin, answer).is_ok()
        })
    }
}

/// Something the person or their organisation set wants the person asked.
fn something_else_asked(details: &Value) -> bool {
    let set = |field: &str| !matches!(details[field], Value::Null | Value::Bool(false));
    let code = &details["decision_reason_code"];
    !details["matched_ask_rule"].is_null()
        || set("hook_asked")
        || set("requires_user_interaction")
        || !(code.is_null() || code == "wide_removal")
}

fn flags_a_delete(details: &Value) -> bool {
    let reason = details["decision_reason"].as_str();
    details["decision_reason_code"] == "wide_removal"
        || reason.is_some_and(|reason| reason.contains("Dangerous rm"))
}
