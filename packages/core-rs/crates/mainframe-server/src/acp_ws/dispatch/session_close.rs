//! `session/close`: the session stops being active at once, so later prompts
//! are refused. Then, in the session's queue order, its open requests are
//! withdrawn, its turn, delegated children and background tasks are stopped,
//! and a cancelled turn's last frames go out before the `{}` reply. Closing
//! an inactive or unknown session is a no-op. The adapter process stays up
//! for the idle release to reclaim.

use std::sync::Arc;
use std::time::Duration;

use mainframe_acp::{gate_request_id, rpc};
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest};
use serde_json::json;
use tokio::sync::broadcast::{Receiver, error::RecvError};

use crate::ctx::AppCtx;

use super::super::facade_conn::FacadeConnection;
use super::params_session_id;

/// How long a close waits for a cancelled turn to report its end.
const TURN_END_TIMEOUT: Duration = Duration::from_secs(10);

pub(super) fn start_close(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) {
    let Some(session_id) = params_session_id(request.params.as_ref()) else {
        let refusal = rpc::invalid_params("session/close requires a sessionId");
        connection.send_json(&rpc::error_response(request.id, refusal));
        return;
    };
    let was_active = connection.deactivate(&session_id);
    // Queued here, on the socket loop, so a close cannot overtake an earlier prompt.
    let wait = connection.enqueue_prompt_lock(&session_id);
    let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
    tokio::spawn(async move {
        let _guard = wait.guard().await;
        let active = connection.deactivate(&session_id) || was_active;
        let outcome = if active {
            close(&ctx, &connection, &session_id).await
        } else {
            Ok(())
        };
        let response = match outcome {
            Ok(()) => rpc::success_response(request.id, json!({})),
            Err(error) => rpc::error_response(request.id, error),
        };
        connection.send_json(&response);
    });
}

async fn close(
    ctx: &AppCtx,
    connection: &FacadeConnection,
    session_id: &str,
) -> Result<(), JsonRpcErrorObject> {
    release_pending(connection, session_id);
    let manager = &ctx.chat.chat_manager;
    let mut finished = ctx.chat.facade_hub.subscribe_turn_finished();
    let working = manager.is_chat_working(session_id);
    manager.kill_background_tasks(session_id).await;
    if let Err(error) = manager.stop_chat(session_id).await {
        tracing::warn!(session_id, %error, "session/close could not stop the session");
        return Err(rpc::internal_error("session could not be stopped"));
    }
    if working && !turn_ended(&mut finished, ctx, session_id).await {
        tracing::warn!(
            session_id,
            "session/close timed out waiting for the turn to end"
        );
        return Err(rpc::internal_error("session did not stop in time"));
    }
    ctx.chat.facade_hub.flush_connection(connection);
    crate::chat_viewers::detach_facade(ctx, connection, session_id);
    Ok(())
}

/// The close cleanup point for requests this connection still holds open on
/// the session: each permission request is withdrawn with `$/cancel_request`
/// before the close replies.
pub(super) fn release_pending(connection: &FacadeConnection, session_id: &str) {
    for (_, gate) in connection.take_session_gates(session_id) {
        let request_id = gate_request_id(&gate.request.request_id);
        connection.send_json(&rpc::cancel_request_notification(&request_id));
    }
}

/// Whether the session's turn ended before [`TURN_END_TIMEOUT`].
async fn turn_ended(finished: &mut Receiver<String>, ctx: &AppCtx, session_id: &str) -> bool {
    let wait = async {
        loop {
            match finished.recv().await {
                Ok(chat_id) if chat_id == session_id => return,
                Ok(_) => {}
                Err(RecvError::Lagged(_)) => {
                    if !ctx.chat.chat_manager.is_chat_working(session_id) {
                        return;
                    }
                }
                Err(RecvError::Closed) => return,
            }
        }
    };
    tokio::time::timeout(TURN_END_TIMEOUT, wait).await.is_ok()
}
