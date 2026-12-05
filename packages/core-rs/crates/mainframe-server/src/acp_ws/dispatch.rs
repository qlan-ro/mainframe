//! Inbound frame routing for one facade connection. Classifies each WS text
//! frame once (`rpc::parse_frame`) and peels off the two stateful flows —
//! `session/resume` (reply + replay + stream seed, ordered atomically through
//! the hub) and gate-answer responses — before falling through to the pure
//! `mainframe_acp::dispatch_with_prompt` dispatcher for `initialize`,
//! `session/prompt`, `session/cancel`, and the unknown-method/malformed-frame
//! errors.

use std::sync::Arc;

use mainframe_acp::prompt::PromptPort;
use mainframe_acp::rpc::{self, InboundFrame};
use mainframe_acp::{DaemonInfo, dispatch_with_prompt};
use mainframe_types::acp::extensions::SessionDetachParams;
use mainframe_types::acp::jsonrpc::JsonRpcResponse;
use tracing::error;

use crate::ctx::AppCtx;

use super::facade_conn::FacadeConnection;
use super::ports::ManagerPorts;

mod gate_answers;
mod history;
mod resume;
use gate_answers::handle_gate_answer;
use resume::start_resume;

/// Handle one inbound text frame. `Some` is a reply the socket loop writes
/// directly, covering every arm except `session/resume` (pushes its own reply
/// through the connection channel so the replay updates cannot overtake it) and
/// the two session methods that run off the loop — `session/prompt` and
/// `session/cancel` (on ordering: a prompt's reply goes through the connection
/// channel and may trail frames its own request caused; `sendPrompt` on the
/// client only reads `_meta.position` from it, and run state comes from the
/// reducer, not reply ordering).
#[expect(clippy::too_many_lines, reason = "ACP frame and method routing table")]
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
    match frame {
        InboundFrame::Response(response) => {
            handle_gate_answer(response, &ctx.chat.facade_hub, &ports, connection).await;
            None
        }
        InboundFrame::Request(request)
            if matches!(
                request.method.as_str(),
                "_mainframe.dev/history_page"
                    | "_mainframe.dev/history_around"
                    | "_mainframe.dev/history_search"
                    | "_mainframe.dev/history_trim"
                    | "_mainframe.dev/subagent_history_page"
                    | "_mainframe.dev/subagent_history_search"
                    | "_mainframe.dev/subagent_history_export"
            ) =>
        {
            history::start(request, ctx, connection, Arc::new(ports));
            None
        }
        InboundFrame::Request(request) if request.method == "session/resume" => {
            if !connection.is_negotiated() {
                return Some(wire(&rpc::error_response(
                    request.id,
                    mainframe_acp::initialize_required(),
                )));
            }
            start_resume(request, ctx, connection, Arc::new(ports));
            None
        }
        InboundFrame::Notification(note) if note.method == "_mainframe.dev/session_detach" => {
            handle_session_detach(note.params, ctx, connection);
            None
        }
        InboundFrame::Request(request) if request.method == "session/prompt" => {
            let session_id = params_session_id(request.params.as_ref());
            handle_session_method(
                InboundFrame::Request(request),
                session_id,
                daemon,
                Arc::new(ports),
                ctx,
                connection,
            );
            None
        }
        InboundFrame::Notification(note) if note.method == "session/cancel" => {
            let session_id = params_session_id(note.params.as_ref());
            handle_session_method(
                InboundFrame::Notification(note),
                session_id,
                daemon,
                Arc::new(ports),
                ctx,
                connection,
            );
            None
        }
        frame => dispatch_fallback(frame, daemon, &ports, connection).await,
    }
}

/// `session/prompt` and `session/cancel`: attach-on-send stays inline, ahead
/// of the spawn so a connection observes the session from the moment it
/// sends, not from whenever the spawned task gets scheduled — but behind the
/// negotiation gate, so a peer whose call is about to be refused never gets a
/// stream.
fn handle_session_method(
    frame: InboundFrame,
    session_id: Option<String>,
    daemon: &DaemonInfo,
    ports: Arc<dyn PromptPort>,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) {
    if connection.is_negotiated()
        && let Some(session_id) = &session_id
    {
        crate::chat_viewers::attach_facade(ctx, connection, session_id);
    }
    spawn_session_method(
        frame,
        session_id,
        daemon.clone(),
        ports,
        Arc::clone(connection),
    );
}

/// What is left once `session/resume`, a gate answer, `session_detach`, and the
/// two spawned session methods are peeled off: `initialize` and the
/// malformed/unknown-method errors. None of them touch a session, so all of
/// them stay inline; a successful `initialize` marks the connection negotiated,
/// and also opted into revision cursors when its params said so. Read from the
/// still-owned `frame` before it moves into `dispatch_with_prompt`, which only
/// reports whether the handshake completed, not what the client asked for
/// inside it.
async fn dispatch_fallback(
    frame: InboundFrame,
    daemon: &DaemonInfo,
    ports: &ManagerPorts,
    connection: &Arc<FacadeConnection>,
) -> Option<String> {
    let opted_into_revision_cursors = initialize_params(&frame)
        .is_some_and(|params| mainframe_acp::client_opts_into_revision_cursors(Some(params)));
    let opted_into_result_previews = initialize_params(&frame)
        .is_some_and(|params| mainframe_acp::client_opts_into_replay_result_previews(Some(params)));
    let opted_into_compressed_replay = initialize_params(&frame)
        .is_some_and(|params| mainframe_acp::client_opts_into_compressed_replay(Some(params)));
    let windowed = initialize_params(&frame)
        .is_some_and(|params| mainframe_acp::client_opts_into_windowed_history(Some(params)));
    let binary_history = initialize_params(&frame)
        .is_some_and(|params| mainframe_acp::client_opts_into_binary_history_frames(Some(params)));
    let turn_rows = initialize_params(&frame)
        .is_some_and(|params| mainframe_acp::client_opts_into_turn_rows(Some(params)));
    let lazy_images = initialize_params(&frame)
        .is_some_and(|params| params["_meta"]["_mainframe.dev"]["lazyToolImages"] == true);
    let outcome = dispatch_with_prompt(frame, daemon, ports, connection.is_negotiated()).await;
    if outcome.negotiated {
        connection.mark_negotiated();
        if lazy_images {
            connection.mark_lazy_tool_images_opted_in();
        }
        if binary_history {
            connection.mark_binary_history_frames_opted_in();
        }
        if turn_rows {
            connection.mark_turn_rows_opted_in();
        }
        if windowed {
            connection.mark_windowed_history_opted_in();
        }
        if opted_into_revision_cursors {
            connection.mark_revision_cursors_opted_in();
        }
        if opted_into_result_previews {
            connection.mark_replay_result_previews_opted_in();
        }
        if opted_into_compressed_replay {
            connection.mark_compressed_replay_opted_in();
        }
    }
    outcome.reply
}

/// `frame`'s params, only for an `initialize` request — `None` for every
/// other frame shape, so a caller cannot accidentally read some other
/// method's params as if they were `initialize`'s.
fn initialize_params(frame: &InboundFrame) -> Option<&serde_json::Value> {
    match frame {
        InboundFrame::Request(request) if request.method == "initialize" => request.params.as_ref(),
        _ => None,
    }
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

/// `_mainframe.dev/session_detach`: drop this connection's stream state
/// and pending gates for the session, the same teardown `ChatEnded` already
/// does — a malformed or missing `sessionId` is silently ignored, matching
/// every other extension notification's tolerance for a stale client.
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
