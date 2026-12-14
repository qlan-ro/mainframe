//! `session/delete`: a soft delete. The session stops on every connection as
//! a `session/close` would stop it there, then no list, resume or prompt finds
//! it again. Every prompt it holds that is not inserted yet, from every
//! connection, is withdrawn as closed, in order with the session's admissions.
//! Its worktree, branch, provider transcript and attachments stay. A session
//! this profile cannot see, or one already deleted, replies `{}`. When the
//! session will not stop, every connection keeps it active.

use std::sync::{Arc, Mutex};

use mainframe_acp::rpc;
use mainframe_chat::chat_manager::is_side_chat;
use mainframe_types::acp::jsonrpc::{JsonRpcErrorObject, JsonRpcRequest, error_codes};
use mainframe_types::acp::session::DeleteSessionRequest;
use mainframe_types::sync::LockExt as _;
use serde_json::json;

use crate::ctx::AppCtx;

use super::super::facade_conn::{FacadeConnection, SessionLockWait};
use super::super::turn_end::TurnEnd;
use super::session_close::release_pending;
use super::session_pending::PendingRequests;
use super::session_scope::profile_chat;

pub(super) fn start_delete(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
) {
    let params = request.params.clone().unwrap_or_default();
    let Ok(DeleteSessionRequest { session_id, .. }) = serde_json::from_value(params) else {
        let refusal = rpc::invalid_params("session/delete requires a sessionId");
        connection.send_json(&rpc::error_response(request.id, refusal));
        return;
    };
    // Here, on the socket loop, so a prompt sent after the delete is refused.
    let was_active = connection.deactivate(&session_id);
    // Both queued here too, so the delete cannot overtake an earlier prompt.
    let place = ctx.chat.prompts.enter_gate(&session_id);
    let wait = connection.enqueue_prompt_lock(&session_id);
    let (ctx, connection) = (Arc::clone(ctx), Arc::clone(connection));
    tokio::spawn(async move {
        let _guard = wait.guard().await;
        let deleting = Deleting {
            requester: &connection,
            session_id: &session_id,
            was_active,
            place,
        };
        let response = match delete(&ctx, deleting).await {
            Ok(()) => rpc::success_response(request.id, json!({})),
            Err(error) => rpc::error_response(request.id, error),
        };
        connection.send_json(&response);
    });
}

/// One `session/delete`, with the gate place it took as it arrived.
struct Deleting<'a> {
    requester: &'a Arc<FacadeConnection>,
    session_id: &'a str,
    was_active: bool,
    place: SessionLockWait,
}

async fn delete(ctx: &AppCtx, deleting: Deleting<'_>) -> Result<(), JsonRpcErrorObject> {
    let Deleting {
        requester,
        session_id,
        was_active,
        place,
    } = deleting;
    let mut peers = Vec::new();
    if was_active {
        peers.push(Arc::clone(requester));
    }
    let outcome = match profile_chat(ctx, requester, session_id).await {
        Ok(chat) if is_side_chat(&chat) => Err(rpc::invalid_params(
            "a side session is deleted with its parent session",
        )),
        Ok(_) => {
            peers.extend(ctx.chat.facade_hub.deactivate_session(session_id));
            // Once no connection admits a prompt for it, so this covers every one claimed.
            let stop = ctx.chat.prompts.delete_session(session_id, place);
            stop.run(remove(ctx, session_id, &peers)).await
        }
        Err(error) if error.code == error_codes::RESOURCE_NOT_FOUND => Ok(()),
        Err(error) => Err(error),
    };
    if outcome.is_err() {
        for peer in &peers {
            peer.reactivate(session_id);
        }
    }
    outcome
}

/// Ends a running turn as `session/close` would, then deletes the session.
/// What each connection holds open goes back to it when nothing stopped.
async fn remove(
    ctx: &AppCtx,
    session_id: &str,
    peers: &[Arc<FacadeConnection>],
) -> Result<(), JsonRpcErrorObject> {
    let held = Mutex::new(
        peers
            .iter()
            .map(|peer| PendingRequests::take(peer, session_id))
            .collect::<Vec<_>>(),
    );
    let outcome = stop_then_delete(ctx, session_id, peers, &held).await;
    held.lock_recover()
        .drain(..)
        .for_each(PendingRequests::restore);
    outcome
}

async fn stop_then_delete(
    ctx: &AppCtx,
    session_id: &str,
    peers: &[Arc<FacadeConnection>],
    held: &Mutex<Vec<PendingRequests>>,
) -> Result<(), JsonRpcErrorObject> {
    let manager = &ctx.chat.chat_manager;
    let hub = &ctx.chat.facade_hub;
    let end = TurnEnd::watch(hub, manager, session_id);
    // A killed process ends its turn without reporting it, so the turn is interrupted first.
    if end.running() {
        if let Err(error) = manager.stop_chat(session_id).await {
            tracing::warn!(session_id, %error, "session/delete could not interrupt the turn");
            return Err(rpc::internal_error("session could not be stopped"));
        }
        withdraw(held);
        if !end.ended(manager, session_id).await {
            tracing::warn!(
                session_id,
                "session/delete timed out waiting for the turn to end"
            );
            return Err(rpc::internal_error("session did not stop in time"));
        }
    }
    let settled = async {
        withdraw(held);
        for peer in peers {
            release_pending(peer, session_id);
            hub.flush_connection(peer);
        }
    };
    match manager.delete_chat(session_id, settled).await {
        Ok(_) => {
            for peer in peers {
                crate::chat_viewers::detach_facade(ctx, peer, session_id);
            }
            Ok(())
        }
        Err(error) => {
            tracing::warn!(session_id, %error, "session/delete could not delete the session");
            Err(rpc::internal_error("session could not be deleted"))
        }
    }
}

fn withdraw(held: &Mutex<Vec<PendingRequests>>) {
    held.lock_recover()
        .drain(..)
        .for_each(PendingRequests::withdraw);
}
