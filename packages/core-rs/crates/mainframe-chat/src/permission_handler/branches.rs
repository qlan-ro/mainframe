//! Where `respond_to_permission` lands once its guards pass: a chat with no
//! live session (start it, then forward), plan mode's clear-context
//! escalation, and the normal forward-and-raise-next path. Split out of
//! `permission_handler.rs` — a pure move.

use mainframe_adapter_api::adapter::InputQuiescence;
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::settings::{ExecutionMode, PermissionMode};
use mainframe_types::sync::LockExt as _;
use std::sync::{Arc, Mutex};

use mainframe_types::adapter::{ControlBehavior, ControlResponse};
use mainframe_types::chat::{ChatMessage, ChatMessageType, MessageContent, ProcessState};
use mainframe_types::content::LeafContent;
use mainframe_types::events::DaemonEvent;

use crate::chat_surface::ChatSurfaceEvent;
use crate::types::ActiveChat;

use super::{ChatPermissionHandler, PermissionError, is_exit_plan_mode};

impl ChatPermissionHandler {
    pub(super) async fn handle_no_session_permission(
        &self,
        chat_id: &str,
        response: ControlResponse,
        active: Option<Arc<Mutex<ActiveChat>>>,
    ) -> Result<(), PermissionError> {
        let settled = self.shared.permissions.lock_recover().end_session(chat_id);
        for request_id in settled {
            self.event_handler
                .notify_chat_surface(ChatSurfaceEvent::GateResolved {
                    chat_id: chat_id.to_string(),
                    request_id,
                });
        }

        if response.behavior == ControlBehavior::Allow
            && is_exit_plan_mode(&response)
            && let Some(active) = &active
        {
            self.plan_mode.handle_no_process(active, &response)?;
        }

        self.start_session(chat_id).await?;

        if let Some(started) = self.shared.active(chat_id)
            && Self::session_spawned(&started)
        {
            let chat = {
                let mut guard = started.lock_recover();
                guard.chat.failed_at = None;
                guard.chat.failure_reason = None;
                guard.chat.stopped_by = None;
                guard.chat.process_state = Some(Some(ProcessState::Working));
                guard.chat.clone()
            };
            self.shared.update_and_emit(
                chat,
                &ChatPatch {
                    failed_at: Some(None),
                    failure_reason: Some(None),
                    stopped_by: Some(None),
                    process_state: Some(Some(ProcessState::Working)),
                    ..Default::default()
                },
            )?;
            let session = started.lock_recover().session.clone();
            if let Some(session) = session {
                session.respond_to_permission(response).await?;
                self.shared.remember_asked(chat_id);
            }
        }
        Ok(())
    }

    pub(super) async fn start_session(&self, chat_id: &str) -> Result<(), PermissionError> {
        let started = self.lifecycle.start_chat_result(chat_id).await;
        started.map_err(|error| {
            self.lifecycle.emit_start_error(chat_id, &error);
            PermissionError::Restart(error)
        })
    }

    /// The agent works in the mode an answer granted, so the chat is set to it.
    fn keep_granted_mode(
        &self,
        active: &Mutex<ActiveChat>,
        response: &ControlResponse,
    ) -> Result<(), PermissionError> {
        let Some(granted) = response.granted_modes().pop() else {
            return Ok(());
        };
        let mode = match granted {
            PermissionMode::Default => Some(ExecutionMode::Default),
            PermissionMode::AcceptEdits => Some(ExecutionMode::AcceptEdits),
            _ => None,
        };
        let patch = ChatPatch {
            permission_mode: mode,
            plan_mode: Some(granted == PermissionMode::Plan),
            ..Default::default()
        };
        let chat = {
            let mut active = active.lock_recover();
            active.chat.permission_mode = mode.or(active.chat.permission_mode);
            active.chat.plan_mode = patch.plan_mode;
            active.chat.clone()
        };
        Ok(self.shared.update_and_emit(chat, &patch)?)
    }

    pub(super) async fn handle_clear_context_permission(
        &self,
        chat_id: &str,
        active: Arc<Mutex<ActiveChat>>,
        response: ControlResponse,
    ) -> Result<(), PermissionError> {
        let previous_session = active.lock_recover().session.clone();
        let result = self
            .plan_mode
            .handle_clear_context(chat_id, &active, response)
            .await;
        if result.is_err() {
            let replaced = previous_session.is_some_and(|previous| {
                active
                    .lock_recover()
                    .session
                    .as_ref()
                    .is_none_or(|session| !Arc::ptr_eq(session, &previous))
            });
            if replaced {
                self.event_handler.fail_plan_restart(chat_id);
            }
        }
        result.map_err(Into::into)
    }

    pub(super) async fn handle_normal_permission(
        &self,
        chat_id: &str,
        active: Arc<Mutex<ActiveChat>>,
        response: ControlResponse,
    ) -> Result<(), PermissionError> {
        let session = active.lock_recover().session.clone();
        let Some(session) = session else {
            return Err(PermissionError::NoSession(chat_id.to_string()));
        };

        session.respond_to_permission(response.clone()).await?;
        self.keep_granted_mode(&active, &response)?;
        // Feedback on a finished Codex plan starts a turn that no send announced.
        if is_exit_plan_mode(&response) && session.turn_quiescence() == InputQuiescence::Busy {
            self.event_handler.turn_began(chat_id);
        }

        // Resolve the gate on the chat-surface seam: the facade's gate registry
        // clears the SAME request for every attached connection.
        self.event_handler
            .notify_chat_surface(ChatSurfaceEvent::GateResolved {
                chat_id: chat_id.to_string(),
                request_id: response.request_id.clone(),
            });

        self.shared
            .permissions
            .lock_recover()
            .answered(chat_id, &response.request_id);
        for event in self.shared.gates_changed(chat_id, true) {
            self.event_handler.notify_chat_surface(event);
        }

        let chat = active.lock_recover().chat.clone();
        self.shared
            .emit(DaemonEvent::ChatUpdated { chat, reason: None });

        if response.behavior == ControlBehavior::Allow && is_exit_plan_mode(&response) {
            self.plan_mode
                .handle_escalation(chat_id, &active, response)
                .await?;
        } else if is_exit_plan_mode(&response) {
            self.shared.schedule_maintenance_drain(chat_id);
        }
        Ok(())
    }

    pub(super) fn transient_text(
        &self,
        chat_id: &str,
        author: ChatMessageType,
        text: &str,
    ) -> ChatMessage {
        self.shared
            .messages
            .lock_recover()
            .create_transient_message(
                chat_id,
                author,
                vec![MessageContent::Leaf(LeafContent::Text {
                    text: text.to_string(),
                    parent_tool_use_id: None,
                })],
                None,
            )
    }
}
