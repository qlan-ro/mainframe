//! The plans a session presents as standard `plan_update`/`plan_removed`
//! updates: the provider's step list (Claude's todos and tasks, Codex's
//! `turn/plan/updated`, a v1 agent's `plan`) under one stable id, and a
//! plan-mode proposal while its `ExitPlanMode` gate waits. A plan is
//! presentation only: approving or rejecting a proposal stays on its gate.

use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::acp::jsonrpc::JsonRpcNotification;
use mainframe_types::acp::plan::{
    PlanContent, PlanEntry, PlanEntryPriority, PlanEntryStatus, PlanRemoved, PlanUpdate,
};
use mainframe_types::acp::update::{SessionUpdate, UpdateSessionNotification};
use mainframe_types::adapter::ControlRequest;
use mainframe_types::chat::{TodoItem, TodoPriority, TodoStatus};
use serde_json::{Value, json};

/// The id of the session's step list, the same across replays and restarts.
pub const TODO_PLAN_ID: &str = "todos";

const PROPOSAL_TOOL: &str = "ExitPlanMode";

/// The step list as it now stands. A provider that empties it has no plan
/// left to show, so the plan is removed rather than shown empty.
pub fn todo_plan(todos: &[TodoItem]) -> SessionUpdate {
    if todos.is_empty() {
        return removed(TODO_PLAN_ID.to_string());
    }
    SessionUpdate::PlanUpdate(PlanUpdate {
        plan: PlanContent::Items {
            plan_id: TODO_PLAN_ID.to_string(),
            entries: todos.iter().map(entry).collect(),
            meta: None,
        },
        meta: None,
    })
}

/// The Markdown plan an `ExitPlanMode` gate asks the user to approve, under
/// an id of its own gate.
pub fn proposal(request: &ControlRequest) -> Option<SessionUpdate> {
    if request.tool_name != PROPOSAL_TOOL {
        return None;
    }
    let content = request.input.get("plan").and_then(Value::as_str)?.trim();
    (!content.is_empty()).then(|| {
        SessionUpdate::PlanUpdate(PlanUpdate {
            plan: PlanContent::Markdown {
                plan_id: proposal_id(&request.request_id),
                content: content.to_string(),
                path: None,
                meta: None,
            },
            meta: None,
        })
    })
}

/// Withdraws the proposal of a gate that settled, whatever the answer.
pub fn proposal_removed(request_id: &str) -> SessionUpdate {
    removed(proposal_id(request_id))
}

/// The plans a resume synchronizes: the step list, and the proposal of each
/// gate still waiting. A client that `keeps_earlier` content is also told
/// that an emptied step list is gone; ACP has it ignore an id it never held.
pub fn current(
    todos: Option<&[TodoItem]>,
    pending: &[ControlRequest],
    keeps_earlier: bool,
) -> Vec<SessionUpdate> {
    let steps = todos
        .filter(|todos| keeps_earlier || !todos.is_empty())
        .map(todo_plan);
    steps
        .into_iter()
        .chain(pending.iter().filter_map(proposal))
        .collect()
}

pub fn notification(session_id: &str, update: SessionUpdate) -> JsonRpcNotification {
    crate::rpc::notification(
        "session/update",
        UpdateSessionNotification {
            session_id: session_id.to_string(),
            update,
            meta: None,
        },
    )
}

fn proposal_id(request_id: &str) -> String {
    format!("plan-proposal-{request_id}")
}

fn removed(plan_id: String) -> SessionUpdate {
    SessionUpdate::PlanRemoved(PlanRemoved {
        plan_id,
        meta: None,
    })
}

/// Providers that do not rank their steps get the neutral priority the
/// schema requires.
fn entry(todo: &TodoItem) -> PlanEntry {
    PlanEntry {
        content: todo.content.clone(),
        priority: match todo.priority {
            Some(TodoPriority::High) => PlanEntryPriority::High,
            Some(TodoPriority::Low) => PlanEntryPriority::Low,
            Some(TodoPriority::Medium) | None => PlanEntryPriority::Medium,
        },
        status: match todo.status {
            TodoStatus::Pending => PlanEntryStatus::Pending,
            TodoStatus::InProgress => PlanEntryStatus::InProgress,
            TodoStatus::Completed => PlanEntryStatus::Completed,
        },
        meta: active_form(todo),
    }
}

/// `_meta["_mainframe.dev"].activeForm`: the wording Claude gives a step while
/// it runs, when that differs from the step itself.
fn active_form(todo: &TodoItem) -> Option<Value> {
    let form = todo.active_form.trim();
    (!form.is_empty() && form != todo.content)
        .then(|| json!({ MAINFRAME_META_NAMESPACE: { "activeForm": form } }))
}

#[cfg(test)]
#[path = "plans_tests.rs"]
mod tests;
