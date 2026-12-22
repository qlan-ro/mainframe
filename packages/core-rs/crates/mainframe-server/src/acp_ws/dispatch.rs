//! Route session operations, prompts, gate answers and history requests
//! after negotiation. Unknown methods fall through to
//! `mainframe_acp::dispatch_frame`.

use std::sync::Arc;

use mainframe_acp::rpc::{self, InboundFrame};
use mainframe_acp::{DaemonInfo, dispatch_frame};
use mainframe_types::acp::config::SET_CONFIG_OPTION_METHOD;
use mainframe_types::acp::extensions::SessionDetachParams;
use mainframe_types::acp::jsonrpc::{JsonRpcNotification, JsonRpcRequest, JsonRpcResponse};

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
pub(crate) use session_delete::delete_run_chat;
mod session_list;
mod session_new;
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
    let frame = match negotiation::admit(frame, daemon, connection) {
        Admission::Route(frame) => frame,
        Admission::Done(reply) => return reply,
    };
    let frame = match child_session::screen(frame, ctx, connection) {
        Ok(frame) => frame,
        Err(reply) => return reply,
    };
    let ports = ManagerPorts::new(Some(ctx.chat.chat_manager.clone()));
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
        InboundFrame::Request(request) if request.method == "session/prompt" => {
            handle_prompt(request, ctx, connection)
        }
        InboundFrame::Notification(note) => {
            handle_notification(note, ctx, connection);
            None
        }
        frame => dispatch_frame(frame, daemon, true).reply,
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

/// `session/prompt` reaches only a session a `session/new` or
/// `session/resume` made active on this connection; another gets `-32002`.
fn handle_prompt(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) -> Option<String> {
    let session_id = params_session_id(request.params.as_ref());
    if let Some(id) = session_id.as_deref().filter(|id| !connection.is_active(id)) {
        return Some(wire(&rpc::error_response(
            request.id,
            rpc::session_not_found(id),
        )));
    }
    ctx.chat.prompts.prompt(request, connection, ctx.clone());
    None
}

/// Notifications get no reply. A `session/cancel` for a session that is not
/// active here is ignored, as ACP requires, so it cannot stop another
/// device's work.
fn handle_notification(
    note: JsonRpcNotification,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) {
    match note.method.as_str() {
        "session/cancel" => {
            let session_id = params_session_id(note.params.as_ref());
            if session_id.is_some_and(|id| connection.is_active(&id)) {
                ctx.chat.prompts.cancel_session(note.params);
            }
        }
        "$/cancel_request" => ctx.chat.prompts.cancel_request(note.params, connection),
        "_mainframe.dev/session_detach" => handle_session_detach(note.params, ctx, connection),
        _ => {}
    }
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
