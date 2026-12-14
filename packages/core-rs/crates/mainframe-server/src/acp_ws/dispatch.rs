//! Route session operations, permission answers and history requests after negotiation.

use std::sync::Arc;

use mainframe_acp::prompt::PromptPort;
use mainframe_acp::rpc::{self, InboundFrame};
use mainframe_acp::{DaemonInfo, dispatch_with_prompt};
use mainframe_types::acp::config::SET_CONFIG_OPTION_METHOD;
use mainframe_types::acp::extensions::SessionDetachParams;
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, JsonRpcResponse};
use tracing::error;

use crate::ctx::AppCtx;

use super::facade_conn::FacadeConnection;
use super::ports::ManagerPorts;

mod child_session;
mod gate_answers;
mod history;
mod negotiation;
mod resume;
mod session_close;
mod session_delete;
mod session_list;
mod session_new;
mod session_pending;
mod session_scope;
mod session_title;
mod work_cancel;
use gate_answers::handle_gate_answer;
use negotiation::Admission;
use resume::start_resume;

/// Handle one inbound text frame. `Some` is a reply the socket loop writes
/// directly; every stateful method answers through the connection channel
/// instead, so its reply keeps its place among the frames it causes.
pub async fn handle_inbound(
    text: &str,
    daemon: &DaemonInfo,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) -> Option<String> {
    let frame = match rpc::parse_frame(text) {
        Ok(frame) => frame,
        Err(error) => {
            return Some(wire(&rpc::error_response(None, error)));
        }
    };
    let ports = ManagerPorts::new(Some(ctx.chat.chat_manager.clone()));
    let frame = match negotiation::admit(frame, daemon, &ports, connection).await {
        Admission::Route(frame) => frame,
        Admission::Done(reply) => return reply,
    };
    let frame = match child_session::screen(frame, ctx, connection) {
        Ok(frame) => frame,
        Err(reply) => return reply,
    };
    match frame {
        InboundFrame::Response(response) => {
            handle_gate_answer(response, &ctx.chat.facade_hub, &ports, connection).await;
            None
        }
        InboundFrame::Request(request) if is_session_lifecycle(&request.method) => {
            route_lifecycle(request, ctx, connection, Arc::new(ports)).await;
            None
        }
        InboundFrame::Request(request) if request.method == SET_CONFIG_OPTION_METHOD => {
            super::session_config::start_set(request, ctx, connection);
            None
        }
        InboundFrame::Request(request) if is_history(&request.method) => {
            history::start(request, ctx, connection, Arc::new(ports));
            None
        }
        InboundFrame::Notification(note) if note.method == "_mainframe.dev/session_detach" => {
            handle_session_detach(note.params, ctx, connection);
            None
        }
        frame @ (InboundFrame::Request(_) | InboundFrame::Notification(_))
            if is_prompt_or_cancel(&frame) =>
        {
            handle_session_method(frame, daemon, Arc::new(ports), connection)
        }
        frame => {
            dispatch_with_prompt(frame, daemon, &ports, true)
                .await
                .reply
        }
    }
}

fn is_session_lifecycle(method: &str) -> bool {
    matches!(
        method,
        "session/new"
            | "session/list"
            | "session/resume"
            | "session/close"
            | "session/set_title"
            | "session/delete"
    )
}

fn is_history(method: &str) -> bool {
    matches!(
        method,
        "_mainframe.dev/history_page"
            | "_mainframe.dev/history_around"
            | "_mainframe.dev/history_search"
            | "_mainframe.dev/history_trim"
            | "_mainframe.dev/subagent_history_page"
            | "_mainframe.dev/subagent_history_search"
            | "_mainframe.dev/subagent_history_export"
    )
}

fn is_prompt_or_cancel(frame: &InboundFrame) -> bool {
    match frame {
        InboundFrame::Request(request) => request.method == "session/prompt",
        InboundFrame::Notification(note) => note.method == "session/cancel",
        InboundFrame::Response(_) => false,
    }
}

/// `session/resume` is checked inline, before it claims a stream, so a
/// refused one leaves an active session untouched and arrival order holds.
async fn route_lifecycle(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
    ports: Arc<ManagerPorts>,
) {
    match request.method.as_str() {
        "session/new" => session_new::start_new(request, ctx, connection),
        "session/list" => session_list::start_list(request, ctx, connection),
        "session/close" => session_close::start_close(request, ctx, connection),
        "session/set_title" => session_title::start_set_title(request, ctx, connection),
        "session/delete" => session_delete::start_delete(request, ctx, connection),
        _ => match session_scope::check_resume(ctx, connection, &request).await {
            Ok(()) => start_resume(request, ctx, connection, ports),
            Err(error) => connection.send_json(&rpc::error_response(request.id, error)),
        },
    }
}

/// `session/prompt` and `session/cancel` reach only a session a `session/new`
/// or `session/resume` made active here: an inactive prompt gets `-32002`
/// and an inactive cancel is ignored, as ACP requires.
fn handle_session_method(
    frame: InboundFrame,
    daemon: &DaemonInfo,
    ports: Arc<dyn PromptPort>,
    connection: &Arc<FacadeConnection>,
) -> Option<String> {
    let params = match &frame {
        InboundFrame::Request(request) => request.params.as_ref(),
        InboundFrame::Notification(note) => note.params.as_ref(),
        InboundFrame::Response(_) => None,
    };
    let session_id = params_session_id(params);
    if let Some(id) = session_id.as_deref().filter(|id| !connection.is_active(id)) {
        return match frame {
            InboundFrame::Request(request) => Some(wire(&rpc::error_response(
                request.id,
                rpc::session_not_found(id),
            ))),
            _ => None,
        };
    }
    spawn_session_method(
        frame,
        session_id,
        daemon.clone(),
        ports,
        Arc::clone(connection),
    );
    None
}

/// The session methods run off the socket-loop task:
/// a cold-chat start's adapter spawn can take seconds, and inlining it would
/// stall every other frame on this connection — heartbeats, a call for a
/// different chat, another chat's `session/update`.
///
/// Both take the SAME per-session lock, so calls for one session run in
/// arrival order: concurrent prompts serialize because queue position
/// depends on enqueue order, and a cancel cannot overtake the prompt it
/// means to stop — inline, it reached `interrupt_chat` while the cold start
/// was still inside `spawn()`, interrupting a turn that had not begun.
fn spawn_session_method(
    frame: InboundFrame,
    session_id: Option<String>,
    daemon: DaemonInfo,
    ports: Arc<dyn PromptPort>,
    connection: Arc<FacadeConnection>,
) {
    let negotiated = connection.is_negotiated();
    // Queued here, on the socket loop, so arrival order is acquisition order.
    let wait = session_id
        .as_deref()
        .map(|id| connection.enqueue_prompt_lock(id));
    let request_id = match &frame {
        InboundFrame::Request(request) => request.id.clone(),
        _ => None,
    };
    tokio::spawn(async move {
        let _guard = match wait {
            Some(wait) => Some(wait.guard().await),
            None => None,
        };
        let task_conn = Arc::clone(&connection);
        // Its own task, so a panic in the dispatch cannot leave a
        // `session/prompt` unanswered: its promise has no other end, and a
        // connection-level heartbeat never reveals one missing reply.
        let work = tokio::spawn(async move {
            let outcome = dispatch_with_prompt(frame, &daemon, ports.as_ref(), negotiated).await;
            if let Some(reply) = outcome.reply {
                task_conn.send_raw(reply);
            }
        });
        if let Err(err) = work.await {
            error!(error = %err,
                session_id = session_id.as_deref().unwrap_or("<none>"),
                answered = request_id.is_some(),
                "session method failed"
            );
            // A notification (`session/cancel`) has no id to answer under;
            // the log is all it gets.
            if let Some(id) = request_id {
                connection.send_json(&rpc::error_response(
                    Some(id),
                    rpc::internal_error("session method failed"),
                ));
            }
        }
    });
}

/// The `sessionId` every session method carries in its params.
pub(super) fn params_session_id(params: Option<&serde_json::Value>) -> Option<String> {
    params?
        .get("sessionId")
        .and_then(|value| value.as_str())
        .map(str::to_string)
}

/// `_mainframe.dev/session_detach`: drop this connection's stream state,
/// pending gates and membership for the session, the same teardown
/// `ChatEnded` does, while its work keeps running — unlike `session/close`.
/// A malformed or missing `sessionId` is silently ignored, matching every
/// other extension notification's tolerance for a stale client.
fn handle_session_detach(
    params: Option<serde_json::Value>,
    ctx: &AppCtx,
    connection: &Arc<FacadeConnection>,
) {
    let Some(params) = params.and_then(|p| serde_json::from_value::<SessionDetachParams>(p).ok())
    else {
        return;
    };
    crate::chat_viewers::detach_facade(ctx, connection, &params.session_id);
}

pub(super) fn wire(response: &JsonRpcResponse) -> String {
    serde_json::to_string(response).unwrap_or_else(|_| {
        r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32603,"message":"internal error"}}"#.into()
    })
}

#[cfg(test)]
#[path = "dispatch_tests.rs"]
mod tests;
