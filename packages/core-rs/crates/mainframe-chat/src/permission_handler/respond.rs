//! `respond_to_permission`: the guards every answer passes (cancelled,
//! stale/duplicate, no live session) and the branch it lands on. Split out of
//! `permission_handler.rs` — a pure move; the branches themselves live in
//! `branches.rs`.

use mainframe_types::adapter::{ControlBehavior, ControlResponse, ControlUpdate};
use mainframe_types::chat::ChatMessageType;
use mainframe_types::sync::LockExt as _;
use tracing::{info, warn};

use crate::permission_manager::{is_finished_plan, is_restored};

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

        self.refuse_read_only_approval(chat_id, &response)?;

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
        mut active: Option<std::sync::Arc<std::sync::Mutex<crate::types::ActiveChat>>>,
    ) -> Result<(), PermissionError> {
        // A plan restored after a restart has no session, and clearing starts a new one.
        if active.is_none() && clears_context(&response) {
            self.lifecycle.load_chat(chat_id).await;
            active = self.shared.active(chat_id);
        }
        let mut spawned = active.as_ref().is_some_and(Self::session_spawned);
        let clears_context = active.is_some() && clears_context(&response);
        // No turn waits on a finished plan, so its answer needs only a session to go on in.
        if !spawned && !clears_context && is_finished_plan(&response.request_id) {
            self.start_session(chat_id).await?;
            active = self.shared.active(chat_id);
            spawned = true;
        }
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
            self.refuse_clear_context(chat_id, &active, &response)?;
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

    pub(super) fn show_text(&self, chat_id: &str, kind: ChatMessageType, text: &str) {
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
