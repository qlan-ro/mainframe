//! Stopping one item of background work: `tool_call/cancel` or
//! `terminal/cancel` for an item that advertises `cancel`, and `session/cancel`
//! for a child that does. Each reaches only an item announced on a session
//! active here. The reply says the stop was accepted; the item's end follows
//! on its own once the provider reports it. The asking client alone gets a
//! notice on the item's session for a stop that left processes running, and
//! for a child's stop that failed, since `session/cancel` has no reply.

use std::sync::Arc;

use mainframe_acp::children::{CancelTarget, is_child_session, root_of};
use mainframe_acp::rpc::{self, InboundFrame};
use mainframe_background_tasks::kill::{KillError, KillOutcome};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest};
use mainframe_types::acp::update::{
    CancelTerminalRequest, CancelToolCallRequest, Notice, NoticeSeverity,
};
use mainframe_types::background_task::BackgroundTaskStatus;
use serde_json::{Value, json};
use tracing::warn;

use crate::ctx::AppCtx;

use super::super::facade_conn::FacadeConnection;

const TOOL_CALL_CANCEL: &str = "tool_call/cancel";
const TERMINAL_CANCEL: &str = "terminal/cancel";

/// What a stop came to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Outcome {
    /// The provider was asked to stop it. `partial` when signals stopped it
    /// but some process it started could not be ended.
    Stopping { partial: bool },
    /// It ended first, or cannot be stopped.
    Ended,
    /// Neither the provider nor a signal stopped it.
    Failed,
}

/// Whether `frame` stops one item, so it may name a child session.
pub(super) fn is_work_cancel(frame: &InboundFrame) -> bool {
    match frame {
        InboundFrame::Request(request) => {
            matches!(request.method.as_str(), TOOL_CALL_CANCEL | TERMINAL_CANCEL)
        }
        InboundFrame::Notification(note) => {
            note.method == "session/cancel"
                && super::params_session_id(note.params.as_ref())
                    .is_some_and(|id| is_child_session(&id))
        }
        InboundFrame::Response(_) => false,
    }
}

pub(super) fn start(frame: InboundFrame, ctx: &Arc<AppCtx>, connection: &Arc<FacadeConnection>) {
    match frame {
        InboundFrame::Request(request) => cancel_item(request, ctx, connection),
        InboundFrame::Notification(note) => {
            let Some(session) = super::params_session_id(note.params.as_ref()) else {
                return;
            };
            // A child that offers no `cancel` ignores it, as ACP requires.
            if let Ok(Some(task_id)) = find_task(connection, &session, CancelTarget::Session) {
                let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
                tokio::spawn(async move {
                    let outcome = stop(&ctx, root_of(&session), &task_id).await;
                    if let Some(notice) = notice_of(outcome, false) {
                        connection.send_notice(&session, notice);
                    }
                });
            }
        }
        InboundFrame::Response(_) => {}
    }
}

fn cancel_item(request: JsonRpcRequest, ctx: &Arc<AppCtx>, connection: &Arc<FacadeConnection>) {
    let id = request.id.clone();
    let found = parse(&request).and_then(|(session, item)| {
        let task = find_task(connection, &session, item.target())?;
        task.map(|task_id| (session, task_id)).ok_or_else(|| {
            rpc::invalid_params(&format!(
                "{} is unknown, has ended, or offers no cancel",
                item.describe()
            ))
        })
    });
    let (session, task_id) = match found {
        Ok(found) => found,
        Err(error) => return connection.send_json(&rpc::error_response(id, error)),
    };
    let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
    tokio::spawn(async move {
        let outcome = stop(&ctx, root_of(&session), &task_id).await;
        let reply = match reply_of(outcome) {
            Ok(result) => rpc::success_response(id, result),
            Err(error) => rpc::error_response(id, error),
        };
        connection.send_json(&reply);
        if let Some(notice) = notice_of(outcome, true) {
            connection.send_notice(&session, notice);
        }
    });
}

/// The task behind `target` on `session`, once the session is active here.
fn find_task(
    connection: &FacadeConnection,
    session: &str,
    target: CancelTarget<'_>,
) -> Result<Option<String>, JsonRpcErrorObject> {
    let root = root_of(session);
    if !connection.is_active(root) {
        return Err(rpc::session_not_found(session));
    }
    Ok(connection.cancel_target(root, session, target))
}

/// Ask the provider to stop the task, or signal its processes if it cannot.
/// The details stay in the log.
async fn stop(ctx: &AppCtx, chat_id: &str, task_id: &str) -> Outcome {
    // The tracker learns of an end before this connection's frames show it.
    if !running(ctx, chat_id, task_id) {
        return Outcome::Ended;
    }
    let result = crate::session_kill_bridge::kill_task(ctx, chat_id, task_id).await;
    match &result {
        Ok(KillOutcome {
            warning: Some(warning),
            ..
        }) => warn!(chat_id, task_id, %warning, "background work stop left processes"),
        Err(error) => warn!(chat_id, task_id, %error, "background work stop failed"),
        Ok(_) => {}
    }
    outcome(result, || running(ctx, chat_id, task_id))
}

fn outcome(result: Result<KillOutcome, KillError>, running: impl FnOnce() -> bool) -> Outcome {
    match result {
        Ok(stopped) => Outcome::Stopping {
            partial: stopped.warning.is_some(),
        },
        Err(KillError::NotFound | KillError::Recovered) => Outcome::Ended,
        Err(_) if !running() => Outcome::Ended,
        Err(_) => Outcome::Failed,
    }
}

fn reply_of(outcome: Outcome) -> Result<Value, JsonRpcErrorObject> {
    match outcome {
        Outcome::Stopping { .. } => Ok(json!({})),
        Outcome::Ended => Err(rpc::invalid_params(
            "the work has ended or cannot be cancelled",
        )),
        Outcome::Failed => Err(rpc::internal_error(
            "the stop failed, and the work may still be running",
        )),
    }
}

/// What the asking client learns beyond a reply, if it got one.
fn notice_of(outcome: Outcome, replied: bool) -> Option<Notice> {
    match outcome {
        Outcome::Stopping { partial: true } => Some(
            Notice::new(
                NoticeSeverity::Warning,
                "Some processes may still be running",
            )
            .with_description("The work stopped, but not every process it started ended."),
        ),
        Outcome::Failed if !replied => Some(
            Notice::new(NoticeSeverity::Error, "Could not stop the agent")
                .with_description("It may still be running. Try stopping it again."),
        ),
        Outcome::Stopping { .. } | Outcome::Ended | Outcome::Failed => None,
    }
}

fn running(ctx: &AppCtx, chat_id: &str, task_id: &str) -> bool {
    let task = ctx.core.background_tasks.get(chat_id, task_id);
    task.is_some_and(|task| task.status == BackgroundTaskStatus::Running)
}

enum Item {
    ToolCall(String),
    Terminal(String),
}

impl Item {
    fn target(&self) -> CancelTarget<'_> {
        match self {
            Item::ToolCall(id) => CancelTarget::ToolCall(id),
            Item::Terminal(id) => CancelTarget::Terminal(id),
        }
    }

    fn describe(&self) -> String {
        match self {
            Item::ToolCall(id) => format!("tool call {id}"),
            Item::Terminal(id) => format!("terminal {id}"),
        }
    }
}

fn parse(request: &JsonRpcRequest) -> Result<(String, Item), JsonRpcErrorObject> {
    let params = request.params.clone().unwrap_or(Value::Null);
    let invalid = |error: serde_json::Error| rpc::invalid_params(&error.to_string());
    if request.method == TOOL_CALL_CANCEL {
        let params: CancelToolCallRequest = serde_json::from_value(params).map_err(invalid)?;
        Ok((params.session_id, Item::ToolCall(params.tool_call_id)))
    } else {
        let params: CancelTerminalRequest = serde_json::from_value(params).map_err(invalid)?;
        Ok((params.session_id, Item::Terminal(params.terminal_id)))
    }
}

#[cfg(test)]
#[path = "work_cancel_tests.rs"]
mod tests;
