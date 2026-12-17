//! `task_status` and `task_cancel`: read (optionally waiting) or stop one of
//! the caller's own delegated tasks.

use std::time::Duration;

use mainframe_types::orchestration::DelegatedTask;
use serde::Deserialize;
use serde_json::{Value, json};

use super::ToolDef;
use crate::calls::CallCtx;
use crate::errors::{ToolError, cap_chars};
use crate::input::{
    Validate, check_id, check_opt_id, check_opt_len, check_range, id_schema, object_schema,
    parse_args, string_schema,
};
use crate::policy::{MAX_SINGLE_WAIT_MS, MAX_WAIT_MS, REASON_MAX, RESULT_BUDGET_BYTES};
use crate::service::OrchestrationService;
use crate::tasks::task_not_found;

const LIST_LIMIT: u32 = 50;
/// A listed task's summary and error, each cut to this.
const LIST_TEXT_CHARS: usize = 200;
/// Room for everything around the listed tasks.
const LIST_ENVELOPE_BYTES: usize = 512;

pub(super) fn status_definition() -> ToolDef {
    ToolDef {
        title: "Delegated task status",
        description: "Read one of this chat's delegated tasks, optionally waiting up to waitMs \
            for it to finish (returns early when its chat needs a permission answer). Each call \
            actually blocks for well under a minute: waitReturned timeout before waitMs has \
            elapsed does not mean anything is wrong, and does not cancel the task — call \
            task_status again with the same taskId to keep waiting. Without taskId, list this \
            chat's newest tasks (at most 50) with their summaries cut short. effort is the \
            reasoning effort the task ran at, null when unknown. Reading a finished task by \
            taskId means its result is not sent again as a message.",
        input_schema: object_schema(
            json!({
                "taskId": id_schema("The task to read."),
                "waitMs": { "type": "integer", "minimum": 0, "maximum": MAX_WAIT_MS,
                            "description": "Default 0; only with taskId." }
            }),
            &[],
        ),
        read_only: true,
        destructive: false,
        idempotent: true,
    }
}

pub(super) fn cancel_definition() -> ToolDef {
    ToolDef {
        title: "Cancel a delegated task",
        description: "Stop one of this chat's delegated tasks and everything it delegated, \
            deepest first. The child chat is kept for the user to open or continue.",
        input_schema: object_schema(
            json!({
                "taskId": id_schema("The task to cancel."),
                "reason": string_schema(REASON_MAX, "Why, recorded on the task.")
            }),
            &["taskId"],
        ),
        read_only: false,
        destructive: true,
        idempotent: true,
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct StatusInput {
    task_id: Option<String>,
    wait_ms: Option<u64>,
}

impl Validate for StatusInput {
    fn validate(&self) -> Result<(), ToolError> {
        check_opt_id("taskId", self.task_id.as_deref())?;
        if let Some(wait) = self.wait_ms {
            check_range("waitMs", wait, 0, MAX_WAIT_MS)?;
            if wait > 0 && self.task_id.is_none() {
                return Err(ToolError::invalid("waitMs requires taskId"));
            }
        }
        Ok(())
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CancelInput {
    task_id: String,
    reason: Option<String>,
}

impl Validate for CancelInput {
    fn validate(&self) -> Result<(), ToolError> {
        check_id("taskId", &self.task_id)?;
        check_opt_len("reason", self.reason.as_deref(), REASON_MAX)
    }
}

/// A task of the caller's; another parent's task reads as not found.
async fn own_task(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    task_id: &str,
) -> Result<DelegatedTask, ToolError> {
    match svc.tasks.get(task_id).await? {
        Some(task) if task.parent_chat_id == ctx.caller.chat_id => Ok(task),
        _ => Err(task_not_found(task_id)),
    }
}

pub(super) async fn run_status(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: StatusInput = parse_args(args)?;
    let Some(task_id) = input.task_id else {
        return list(svc, ctx).await;
    };
    own_task(svc, ctx, &task_id).await?;
    let wait = input.wait_ms.unwrap_or(0);
    if wait == 0 {
        let task = svc.advance_for_read(ctx, &task_id).await?;
        return svc.task_result(&task, None).await;
    }
    let _slot = ctx.caller.begin_wait()?;
    // Capped well under a minute per call regardless of waitMs: see
    // `policy::MAX_SINGLE_WAIT_MS`. `waitReturned: "timeout"` already tells
    // the agent the task is not finished and not cancelled, so no separate
    // "still waiting" signal is needed here the way `chat_wait` needs one.
    let capped = Duration::from_millis(wait).min(Duration::from_millis(MAX_SINGLE_WAIT_MS));
    let (task, returned) = svc.wait_task(ctx, &task_id, capped).await?;
    svc.task_result(&task, Some(returned)).await
}

/// The caller's newest tasks, with long texts cut and the list ended early when
/// the result budget runs out. Reading one task by id returns its full text,
/// so a list acknowledges nothing.
async fn list(svc: &OrchestrationService, ctx: &CallCtx) -> Result<Value, ToolError> {
    let tasks = svc.tasks.by_parent(&ctx.caller.chat_id, LIST_LIMIT).await?;
    let mut used = 0;
    let mut listed = Vec::new();
    for mut task in tasks {
        for text in [&mut task.summary, &mut task.error].into_iter().flatten() {
            *text = cap_chars(text, LIST_TEXT_CHARS);
        }
        let result = svc.task_result(&task, None).await?;
        used += result.to_string().len() + 1;
        if used > RESULT_BUDGET_BYTES - LIST_ENVELOPE_BYTES {
            break;
        }
        listed.push(result);
    }
    Ok(json!({ "tasks": listed }))
}

pub(super) async fn run_cancel(
    svc: &OrchestrationService,
    ctx: &CallCtx,
    args: Value,
) -> Result<Value, ToolError> {
    let input: CancelInput = parse_args(args)?;
    svc.active_caller(ctx).await?;
    let task = own_task(svc, ctx, &input.task_id).await?;
    let mut cancelled = Vec::new();
    if !task.status.is_terminal() {
        svc.try_cancel_task(&task, input.reason, &mut cancelled)
            .await?;
    }
    cancelled.retain(|id| *id != input.task_id);
    let task = own_task(svc, ctx, &input.task_id).await?;
    // A task that finished first: its result is in this reply.
    let task = svc.acknowledge(ctx, task).await?;
    let mut result = svc.task_result(&task, None).await?;
    result["cancelledDescendantTaskIds"] = json!(cancelled);
    Ok(result)
}

#[cfg(test)]
#[path = "task_status_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "task_status_queued_tests.rs"]
mod queued_tests;
