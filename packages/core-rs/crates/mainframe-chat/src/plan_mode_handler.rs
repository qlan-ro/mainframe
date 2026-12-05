use mainframe_types::sync::LockExt as _;
use std::sync::{Arc, Mutex};

use mainframe_adapter_api::{AdapterError, PlanActionContext, PlanModeActionHandler};
use mainframe_types::adapter::ControlResponse;
use mainframe_types::chat::Chat;
use mainframe_types::seam_error::SeamError;
use mainframe_types::settings::ExecutionMode;
use tracing::warn;

use crate::types::ActiveChat;

/// The plan-mode dispatcher's dependency surface.
///
/// A `PlanActionContext` is assembled from the db, messages, permissions and
/// the active session by `action_context` (chat_manager implements it — it owns
/// those pieces). The adapter's plan-mode handler is abstracted behind
/// `resolve_plan_mode_handler`, backed by `Adapter::create_plan_mode_handler`.
pub trait PlanModeContext: Send + Sync {
    /// `db.chats.update(chatId, { permissionMode, planMode })`.
    fn update_and_emit(
        &self,
        chat: Chat,
        permission_mode: ExecutionMode,
        plan_mode: bool,
    ) -> Result<(), SeamError>;
    /// `adapter?.createPlanModeHandler()` — `None` when the adapter has no handler.
    fn resolve_plan_mode_handler(&self, adapter_id: &str)
    -> Option<Arc<dyn PlanModeActionHandler>>;
    /// Build the action context for `chat_id`. `request_id` is threaded through
    /// so `PlanActionContext::permissions_shift` can pop on a front match
    /// (`PermissionManager::shift(chat_id, request_id)`).
    fn action_context(
        &self,
        chat_id: &str,
        request_id: &str,
        continues_turn: bool,
    ) -> Arc<dyn PlanActionContext>;
}

/// Adapter-agnostic dispatcher for plan-mode actions.
///
/// Runtime behavior is delegated to the adapter's `createPlanModeHandler()`
/// factory (see `PlanModeActionHandler`). The dispatcher only preserves the
/// direct no-process permissionMode/planMode update — there is no live session
/// to act on at that point so the adapter handler has nothing to run.
pub struct PlanModeHandler<C: PlanModeContext> {
    ctx: C,
}

impl<C: PlanModeContext> PlanModeHandler<C> {
    pub fn new(ctx: C) -> Self {
        Self { ctx }
    }

    /// No active session path. Persist the chosen execution mode and clear
    /// planMode so a follow-up spawn starts out of plan. The adapter handler is
    /// intentionally NOT invoked here — there is no session for it to manipulate.
    pub(crate) fn handle_no_process(
        &self,
        active: &Arc<Mutex<ActiveChat>>,
        response: &ControlResponse,
    ) -> Result<(), SeamError> {
        let exec = response.execution_mode.unwrap_or(ExecutionMode::Default);
        let snapshot = {
            let guard = active.lock_recover();
            if Some(exec) != guard.chat.permission_mode || guard.chat.plan_mode == Some(true) {
                let mut chat = guard.chat.clone();
                chat.permission_mode = Some(exec);
                chat.plan_mode = Some(false);
                Some(chat)
            } else {
                None
            }
        };
        if let Some(chat) = snapshot {
            self.ctx.update_and_emit(chat, exec, false)?;
            let mut guard = active.lock_recover();
            guard.chat.permission_mode = Some(exec);
            guard.chat.plan_mode = Some(false);
        }
        Ok(())
    }

    /// User approved AND asked to clear context. Delegates to the adapter handler.
    pub(crate) async fn handle_clear_context(
        &self,
        chat_id: &str,
        active: &Arc<Mutex<ActiveChat>>,
        response: ControlResponse,
    ) -> Result<(), AdapterError> {
        let adapter_id = active.lock_recover().chat.adapter_id.clone();
        let Some(handler) = self.ctx.resolve_plan_mode_handler(&adapter_id) else {
            warn!(chat_id, adapter_id, "no plan-mode handler for adapter");
            return Ok(());
        };
        let continues_turn = response
            .updated_input
            .as_ref()
            .and_then(|input| input.get("plan"))
            .is_some_and(serde_json::Value::is_string);
        let action_ctx = self
            .ctx
            .action_context(chat_id, &response.request_id, continues_turn);
        handler
            .on_approve_and_clear_context(response, action_ctx.as_ref())
            .await
    }

    /// User approved without clearing context. Delegates to the adapter handler.
    pub(crate) async fn handle_escalation(
        &self,
        chat_id: &str,
        active: &Arc<Mutex<ActiveChat>>,
        response: ControlResponse,
    ) -> Result<(), AdapterError> {
        let adapter_id = active.lock_recover().chat.adapter_id.clone();
        let Some(handler) = self.ctx.resolve_plan_mode_handler(&adapter_id) else {
            warn!(chat_id, adapter_id, "no plan-mode handler for adapter");
            return Ok(());
        };
        let action_ctx = self
            .ctx
            .action_context(chat_id, &response.request_id, false);
        handler.on_approve(response, action_ctx.as_ref()).await
    }
}
