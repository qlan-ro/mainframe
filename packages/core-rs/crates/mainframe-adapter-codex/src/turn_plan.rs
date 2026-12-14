//! `turn/plan/updated`: the whole step list Codex's `update_plan` tool keeps,
//! sent again on each change. Only the parent thread's list is the session's.

use std::sync::Arc;

use mainframe_adapter_api::SessionSink;
use mainframe_types::chat::{TodoItem, TodoStatus};
use serde::Deserialize;

use crate::event_mapper::{Owner, resolve_owner};
use crate::session_state::CodexSessionState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TurnPlanUpdatedParams {
    #[serde(default)]
    thread_id: Option<String>,
    plan: Vec<TurnPlanStep>,
}

#[derive(Debug, Deserialize)]
struct TurnPlanStep {
    step: String,
    status: TurnPlanStepStatus,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
enum TurnPlanStepStatus {
    Pending,
    InProgress,
    Completed,
}

pub(crate) fn handle_turn_plan_updated(
    params: TurnPlanUpdatedParams,
    sink: &Arc<dyn SessionSink>,
    state: &CodexSessionState,
) {
    if !matches!(
        resolve_owner(params.thread_id.as_deref(), state),
        Owner::Parent
    ) {
        return;
    }
    let todos = params
        .plan
        .into_iter()
        .map(|step| TodoItem {
            active_form: step.step.clone(),
            content: step.step,
            status: match step.status {
                TurnPlanStepStatus::Pending => TodoStatus::Pending,
                TurnPlanStepStatus::InProgress => TodoStatus::InProgress,
                TurnPlanStepStatus::Completed => TodoStatus::Completed,
            },
            priority: None,
        })
        .collect();
    sink.on_todo_update(todos);
}
