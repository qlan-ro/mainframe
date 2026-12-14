//! `session/close`: the session stops being active here at once, so later
//! prompts from this connection are refused, and every prompt the session
//! holds that is not inserted yet is withdrawn, from every connection. Then,
//! in the session's queue order, its open requests are withdrawn, the held
//! prompts are taken back, its turn, delegated children and background tasks
//! are stopped, and a cancelled turn's last frames go out before the `{}`
//! reply. Closing an inactive or unknown session is a no-op. The adapter
//! process stays up for the idle release to reclaim.

use std::sync::Arc;

use mainframe_acp::rpc;
use mainframe_chat::chat_manager::SendError;
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest};
use serde_json::json;

use crate::ctx::AppCtx;

use super::super::facade_conn::{FacadeConnection, SessionLockWait};
use super::super::prompts::SessionStop;
use super::super::turn_end::TurnEnd;
use super::params_session_id;
use super::session_pending::PendingRequests;

/// A close's place at the session's gate, taken as it arrived: its Stop has
/// begun when the session was active here then.
enum Closing {
    Begun(SessionStop),
    Queued(SessionLockWait),
}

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
    // Both queued here, on the socket loop, so a close cannot overtake an earlier prompt.
    let prompts = &ctx.chat.prompts;
    let place = prompts.enter_gate(&session_id);
    let wait = connection.enqueue_prompt_lock(&session_id);
    // Withdrawn here when active, so the close covers exactly the prompts before it.
    let closing = if was_active {
        Closing::Begun(prompts.close_session(&session_id, connection, place))
    } else {
        Closing::Queued(place)
    };
    let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
    tokio::spawn(async move {
        let _guard = wait.guard().await;
        // A resume queued ahead of the close may have made the session active again.
        let stop = match (connection.deactivate(&session_id), closing) {
            (_, Closing::Begun(stop)) => Some(stop),
            (true, Closing::Queued(place)) => {
                let prompts = &ctx.chat.prompts;
                Some(prompts.close_session(&session_id, &connection, place))
            }
            (false, Closing::Queued(_)) => None,
        };
        let outcome = match stop {
            Some(stop) => close(&ctx, &connection, &session_id, stop).await,
            None => Ok(()),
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
    connection: &Arc<FacadeConnection>,
    session_id: &str,
    stop: SessionStop,
) -> Result<(), JsonRpcErrorObject> {
    release_pending(connection, session_id);
    let stopped = stop.run(stop_session(ctx, session_id)).await;
    if let Err(error) = stop_outcome(session_id, stopped) {
        // The session goes on here, so the client can close it again.
        connection.reactivate(session_id);
        return Err(error);
    }
    ctx.chat.facade_hub.flush_connection(connection);
    crate::chat_viewers::close_facade_session(ctx, connection, session_id);
    Ok(())
}

fn stop_outcome(
    session_id: &str,
    stopped: Result<bool, SendError>,
) -> Result<(), JsonRpcErrorObject> {
    match stopped {
        Ok(true) => Ok(()),
        Ok(false) => {
            tracing::warn!(
                session_id,
                "session/close timed out waiting for the turn to end"
            );
            Err(rpc::internal_error("session did not stop in time"))
        }
        Err(error) => {
            tracing::warn!(session_id, %error, "session/close could not stop the session");
            Err(rpc::internal_error("session could not be stopped"))
        }
    }
}

/// Stops the session's turn, delegated children and background tasks:
/// whether the turn, if one ran, ended in time.
async fn stop_session(ctx: &AppCtx, session_id: &str) -> Result<bool, SendError> {
    let manager = &ctx.chat.chat_manager;
    let end = TurnEnd::watch(&ctx.chat.facade_hub, manager, session_id);
    manager.kill_background_tasks(session_id).await;
    manager.stop_chat(session_id).await?;
    Ok(end.ended(manager, session_id).await)
}

/// Withdraws what this connection still holds open on the session before the
/// reply (see [`PendingRequests`]).
pub(super) fn release_pending(connection: &Arc<FacadeConnection>, session_id: &str) {
    PendingRequests::take(connection, session_id).withdraw();
}
