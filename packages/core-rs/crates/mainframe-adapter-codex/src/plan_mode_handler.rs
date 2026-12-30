//! What the chat does once a Codex plan is approved. The session has answered
//! the plan's card by then (`session_plan.rs`); a revision is its next turn,
//! and a rejection leaves the chat planning.

use mainframe_adapter_api::{
    AdapterError, BoxFuture, ControlResponse, PlanActionContext, PlanChatUpdate,
    PlanModeActionHandler, clear_context_and_restart,
};
use mainframe_types::settings::ExecutionMode;

pub(crate) struct CodexPlanModeHandler;

impl PlanModeActionHandler for CodexPlanModeHandler {
    fn on_approve<'a>(
        &'a self,
        response: ControlResponse,
        ctx: &'a dyn PlanActionContext,
    ) -> BoxFuture<'a, Result<(), AdapterError>> {
        Box::pin(async move {
            let mode = response.execution_mode.unwrap_or(ExecutionMode::Default);
            ctx.session_set_permission_mode(mode).await?;
            ctx.update_chat(PlanChatUpdate {
                plan_mode: Some(false),
                permission_mode: Some(mode),
                clear_vendor_session_id: false,
            })?;
            ctx.send_message("Implement the plan.".to_owned()).await
        })
    }

    fn on_approve_and_clear_context<'a>(
        &'a self,
        response: ControlResponse,
        ctx: &'a dyn PlanActionContext,
    ) -> BoxFuture<'a, Result<(), AdapterError>> {
        Box::pin(async move {
            ctx.permissions_shift();
            if ctx.session_is_spawned() {
                ctx.session_kill().await?;
                ctx.clear_active_session();
            }
            clear_context_and_restart(&response, ctx).await
        })
    }

    fn on_reject<'a>(
        &'a self,
        _response: ControlResponse,
        _ctx: &'a dyn PlanActionContext,
    ) -> BoxFuture<'a, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }

    fn on_revise<'a>(
        &'a self,
        _feedback: String,
        _response: ControlResponse,
        _ctx: &'a dyn PlanActionContext,
    ) -> BoxFuture<'a, Result<(), AdapterError>> {
        Box::pin(async { Ok(()) })
    }
}
