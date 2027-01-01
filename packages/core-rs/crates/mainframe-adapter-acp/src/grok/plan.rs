//! Grok's request to leave plan mode, shown on the plan card, and what its answer does to the chat.

use crate::AdapterError;
use mainframe_adapter_api::{
    BoxFuture, PlanActionContext, PlanChatUpdate, PlanModeActionHandler, clear_context_and_restart,
};
use mainframe_types::{
    adapter::{ControlBehavior, ControlRequest, ControlResponse},
    settings::ExecutionMode,
};
use serde_json::{Value, json};

pub const METHOD: &str = "exit_plan_mode";
pub const TOOL: &str = "ExitPlanMode";
pub const ENTER_METHOD: &str = "enter_plan_mode";
pub const ENTER_TOOL: &str = "EnterPlanMode";

pub fn request(p: &Value) -> ControlRequest {
    ControlRequest {
        request_id: String::new(),
        tool_name: TOOL.into(),
        tool_use_id: p["toolCallId"].as_str().unwrap_or_default().into(),
        input: [
            (
                "plan".into(),
                json!(body(p["planContent"].as_str().unwrap_or_default())),
            ),
            ("allowedPrompts".into(), json!([])),
        ]
        .into(),
        suggestions: vec![],
        decision_reason: None,
        options: None,
    }
}

/// The plan without the front matter Grok keeps its own notes in.
fn body(plan: &str) -> &str {
    let fenced = plan.strip_prefix("---\n");
    fenced
        .and_then(|rest| rest.split_once("\n---\n"))
        .map_or(plan, |(_, body)| body.trim_start())
}

/// Grok revises at once on a bare refusal, so one says to wait.
pub fn answer(r: &ControlResponse) -> Value {
    if r.behavior == ControlBehavior::Allow {
        return json!({"outcome":"approved"});
    }
    let feedback = r.message.as_deref().filter(|m| !m.trim().is_empty());
    feedback.map_or_else(cancelled, |f| json!({"outcome":"cancelled","feedback":f}))
}

pub fn cancelled() -> Value {
    json!({"outcome":"cancelled","feedback":
        "The user rejected this plan. Do not revise it or start any work. Wait for their next message."
    })
}

pub struct Handler;
type Done<'a> = BoxFuture<'a, Result<(), AdapterError>>;

impl PlanModeActionHandler for Handler {
    /// The session answered Grok already, which goes on to build the plan in the same turn.
    fn on_approve<'a>(
        &'a self,
        response: ControlResponse,
        ctx: &'a dyn PlanActionContext,
    ) -> Done<'a> {
        Box::pin(async move {
            let mode = response.execution_mode.unwrap_or(ExecutionMode::Default);
            ctx.update_chat(PlanChatUpdate {
                plan_mode: Some(false),
                permission_mode: Some(mode),
                clear_vendor_session_id: false,
            })
        })
    }

    fn on_approve_and_clear_context<'a>(
        &'a self,
        response: ControlResponse,
        ctx: &'a dyn PlanActionContext,
    ) -> Done<'a> {
        Box::pin(async move {
            ctx.permissions_shift();
            if ctx.session_is_spawned() {
                ctx.session_kill().await?;
                ctx.clear_active_session();
            }
            clear_context_and_restart(&response, ctx).await
        })
    }

    fn on_reject<'a>(&'a self, _: ControlResponse, _: &'a dyn PlanActionContext) -> Done<'a> {
        Box::pin(async { Ok(()) })
    }

    fn on_revise<'a>(
        &'a self,
        _: String,
        _: ControlResponse,
        _: &'a dyn PlanActionContext,
    ) -> Done<'a> {
        Box::pin(async { Ok(()) })
    }
}
