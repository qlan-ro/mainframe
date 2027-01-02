//! `respond_to_permission`: the guards every answer passes (cancelled,
//! stale/duplicate, no live session) and the branch it lands on. Split out of
//! `permission_handler.rs` — a pure move; the branches themselves live in
//! `branches.rs`.

use mainframe_types::adapter::{ControlBehavior, ControlResponse, ControlUpdate};
use mainframe_types::chat::ChatMessageType;
use mainframe_types::settings::ExecutionMode;
use mainframe_types::sync::LockExt as _;
use tracing::{info, warn};

use crate::permission_manager::is_restored;

use super::{ChatPermissionHandler, PermissionError, is_exit_plan_mode};

fn clears_context(response: &ControlResponse) -> bool {
    response.clear_context == Some(true)
        && response.behavior == ControlBehavior::Allow
        && is_exit_plan_mode(response)
}

impl ChatPermissionHandler {
    pub async fn respond_to_permission(
        &self,
        chat_id: &str,
        mut response: ControlResponse,
    ) -> Result<(), PermissionError> {
        let key = format!("{chat_id}/{}", response.request_id);
        let lock = self.answers.get(&key);
        let Ok(_guard) = lock.try_lock() else {
            return Err(PermissionError::AlreadyAnswering);
        };
        if self
            .shared
            .permissions
            .lock_recover()
            .is_stopping(chat_id, &response.request_id)
        {
            return Err(PermissionError::Stopping(chat_id.to_owned()));
        }
        if self.response_was_cancelled(chat_id, &response) {
            return Ok(());
        }

        let active = self.shared.active(chat_id);

        if self.response_is_stale(chat_id, &response, active.as_ref()) {
            return Ok(());
        }

        // Every client's answer passes here, so no client can save more than this.
        let withheld = response.withhold_ungrantable();
        self.forward_response(chat_id, response, active).await?;
        if !withheld.is_empty() {
            self.report_withheld(chat_id, &withheld);
        }
        Ok(())
    }

    async fn forward_response(
        &self,
        chat_id: &str,
        response: ControlResponse,
        active: Option<std::sync::Arc<std::sync::Mutex<crate::types::ActiveChat>>>,
    ) -> Result<(), PermissionError> {
        let spawned = active.as_ref().is_some_and(Self::session_spawned);
        // A plan restored after a restart has no session, and clearing starts a new one.
        let clears_context = active.is_some() && clears_context(&response);
        if !spawned && !clears_context {
            warn!(
                chat_id,
                request_id = response.request_id,
                tool_name = ?response.tool_name,
                behavior = ?response.behavior,
                "no active session, will start fresh"
            );
            return self
                .handle_no_session_permission(chat_id, response, active)
                .await;
        }
        let Some(active) = active else {
            return Ok(()); // both conditions imply `Some`; defensive early-out
        };

        info!(
            chat_id,
            request_id = response.request_id,
            tool_name = ?response.tool_name,
            behavior = ?response.behavior,
            "forwarding to session"
        );

        if clears_context {
            self.refuse_to_end_background_work(chat_id, &active)?;
        } else {
            self.refuse_plan_approval(chat_id, &active, &response)?;
        }

        if let Some(text) = &response.message {
            self.show_text(chat_id, ChatMessageType::User, text);
        }

        if clears_context {
            return self
                .handle_clear_context_permission(chat_id, active, response)
                .await;
        }

        self.handle_normal_permission(chat_id, active, response)
            .await
    }

    fn refuse_to_end_background_work(
        &self,
        chat_id: &str,
        active: &std::sync::Mutex<crate::types::ActiveChat>,
    ) -> Result<(), PermissionError> {
        let deps = &self.shared.deps;
        let live = deps.tracker_list_live(chat_id);
        if live.iter().all(|task| task.recovered == Some(true)) {
            return Ok(());
        }
        let adapter_id = active.lock_recover().chat.adapter_id.clone();
        let refusal = PermissionError::BackgroundWork(deps.adapter_fork_info(&adapter_id).name);
        self.show_text(chat_id, ChatMessageType::System, &refusal.to_string());
        Err(refusal)
    }

    /// Asked before the CLI hears the approval, so the gate stays open to another answer.
    fn refuse_plan_approval(
        &self,
        chat_id: &str,
        active: &std::sync::Mutex<crate::types::ActiveChat>,
        response: &ControlResponse,
    ) -> Result<(), PermissionError> {
        if response.behavior != ControlBehavior::Allow || !is_exit_plan_mode(response) {
            return Ok(());
        }
        let mode = response.execution_mode.unwrap_or(ExecutionMode::Default);
        let session = active.lock_recover().session.clone();
        let Some(refusal) = session.and_then(|s| s.permission_mode_refusal(mode)) else {
            return Ok(());
        };
        self.show_text(chat_id, ChatMessageType::System, &refusal.to_string());
        Err(PermissionError::ModeRefused(refusal))
    }

    fn show_text(&self, chat_id: &str, kind: ChatMessageType, text: &str) {
        let message = self.transient_text(chat_id, kind, text);
        self.shared.messages.lock_recover().append(chat_id, message);
        self.event_handler.emit_display(chat_id);
    }

    /// A line in the session for what the answer asked to save and did not.
    fn report_withheld(&self, chat_id: &str, withheld: &[ControlUpdate]) {
        let what: Vec<String> = withheld.iter().map(ControlUpdate::withheld_label).collect();
        let what = what.join("; ");
        warn!(chat_id, withheld = what, "permission answer narrowed");
        let text = format!("Not saved with the permission answer: {what}.");
        self.show_text(chat_id, ChatMessageType::System, &text);
    }

    /// One line of Mainframe's own in the session.
    pub(crate) fn notice(&self, chat_id: &str, text: &str) {
        self.show_text(chat_id, ChatMessageType::System, text);
    }

    fn response_was_cancelled(&self, chat_id: &str, response: &ControlResponse) -> bool {
        if self
            .shared
            .permissions
            .lock_recover()
            .was_cancelled(chat_id, &response.request_id)
        {
            info!(
                chat_id,
                request_id = response.request_id,
                "request was cancelled by the CLI, dropping the answer"
            );
            return true;
        }

        false
    }
    fn response_is_stale(
        &self,
        chat_id: &str,
        response: &ControlResponse,
        active: Option<&std::sync::Arc<std::sync::Mutex<crate::types::ActiveChat>>>,
    ) -> bool {
        // Guard: reject stale/duplicate responses.
        if let Some(cell) = active {
            let open = self
                .shared
                .permissions
                .lock_recover()
                .is_raised(chat_id, &response.request_id);
            // The session never raised a restored request, so it has no use for the answer.
            let unknown = self.has_pending(chat_id) || is_restored(&response.request_id);
            if Self::session_spawned(cell) && unknown && !open {
                warn!(
                    chat_id,
                    request_id = response.request_id,
                    "requestId matches no open request, ignoring stale response"
                );
                return true;
            }
        }

        false
    }
}

impl ChatPermissionHandler {
    pub(crate) async fn answer_notice(
        &self,
        chat_id: &str,
        id: &str,
        behavior: ControlBehavior,
        command: Option<&str>,
    ) -> bool {
        use mainframe_services::push::{NoticeChoice, notice_choice};
        let Some(active) = self.shared.active(chat_id) else {
            return false;
        };
        if !Self::session_spawned(&active) {
            return false;
        }
        let Some(request) = self
            .shared
            .permissions
            .lock_recover()
            .for_notice(chat_id, id)
        else {
            return false;
        };
        let lock = self
            .answers
            .get(&format!("{chat_id}/{}", request.request_id));
        let Ok(_guard) = lock.try_lock() else {
            return false;
        };
        let folder = self.shared.session_folder(chat_id);
        let allowed = match (behavior, notice_choice(&request, folder.as_deref())) {
            (ControlBehavior::Allow, NoticeChoice::Command(whole)) => command == Some(whole),
            (ControlBehavior::Deny, NoticeChoice::Command(_) | NoticeChoice::Reject) => {
                command.is_none()
            }
            _ => false,
        };
        if !allowed
            || self
                .shared
                .permissions
                .lock_recover()
                .for_notice(chat_id, id)
                .as_ref()
                != Some(&request)
        {
            return false;
        }
        let response = notice_response(request, behavior);
        self.handle_normal_permission(chat_id, active, response)
            .await
            .is_ok()
    }
}

fn notice_response(
    request: mainframe_types::adapter::ControlRequest,
    behavior: ControlBehavior,
) -> ControlResponse {
    ControlResponse {
        request_id: request.request_id,
        tool_use_id: request.tool_use_id,
        tool_name: Some(request.tool_name),
        behavior,
        updated_input: None,
        question_answers: None,
        updated_permissions: None,
        message: None,
        execution_mode: None,
        clear_context: None,
        scope: Some(mainframe_types::adapter::PermissionScope::Once),
    }
}
