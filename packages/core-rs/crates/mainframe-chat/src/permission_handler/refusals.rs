//! Answers refused before anything is ended, so the request stays open to another one.

use mainframe_types::adapter::{ControlBehavior, ControlResponse};
use mainframe_types::chat::ChatMessageType;
use mainframe_types::settings::ExecutionMode;
use mainframe_types::sync::LockExt as _;
use std::sync::Mutex;

use super::{ChatPermissionHandler, PermissionError, is_exit_plan_mode};
use crate::types::ActiveChat;

impl ChatPermissionHandler {
    /// A chat that takes no more input can't carry out a plan.
    pub(super) fn refuse_read_only_approval(
        &self,
        chat_id: &str,
        response: &ControlResponse,
    ) -> Result<(), PermissionError> {
        if response.behavior != ControlBehavior::Allow || !is_exit_plan_mode(response) {
            return Ok(());
        }
        let Some(reason) = self.shared.deps.read_only(chat_id)? else {
            return Ok(());
        };
        self.refused(chat_id, PermissionError::ReadOnly(reason.refusal()))
    }

    pub(super) fn refuse_clear_context(
        &self,
        chat_id: &str,
        active: &Mutex<ActiveChat>,
        response: &ControlResponse,
    ) -> Result<(), PermissionError> {
        if self.ends_background_work(chat_id, active) {
            let adapter_id = active.lock_recover().chat.adapter_id.clone();
            let name = self.shared.deps.adapter_fork_info(&adapter_id).name;
            return self.refused(chat_id, PermissionError::BackgroundWork(name));
        }
        let input = response.updated_input.as_ref();
        let plan = input.and_then(|input| input.get("plan")?.as_str());
        if plan.is_none_or(|plan| plan.trim().is_empty()) {
            return self.refused(chat_id, PermissionError::NoPlanText);
        }
        Ok(())
    }

    /// The tracker misses Codex's commands, and its helpers once the turn is over. The session may
    /// report to the chat meanwhile, so the chat is not locked while it is asked.
    fn ends_background_work(&self, chat_id: &str, active: &Mutex<ActiveChat>) -> bool {
        let live = self.shared.deps.tracker_list_live(chat_id);
        if live.iter().any(|task| task.recovered != Some(true)) {
            return true;
        }
        let session = active.lock_recover().session.clone();
        session.is_some_and(|session| session.is_spawned() && session.works_beside_turn())
    }

    /// Asked before the CLI hears the approval, so the gate stays open to another answer.
    pub(super) fn refuse_plan_approval(
        &self,
        chat_id: &str,
        active: &Mutex<ActiveChat>,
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
        self.refused(chat_id, PermissionError::ModeRefused(refusal))
    }

    fn refused(&self, chat_id: &str, refusal: PermissionError) -> Result<(), PermissionError> {
        self.show_text(chat_id, ChatMessageType::System, &refusal.to_string());
        Err(refusal)
    }
}
