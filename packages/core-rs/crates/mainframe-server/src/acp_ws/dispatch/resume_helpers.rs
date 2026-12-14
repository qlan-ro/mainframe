use crate::acp_ws::facade_conn::rpc_id_string;
use crate::ctx::AppCtx;
use std::sync::Arc;

/// The queued-prompt snapshot every resume replay closes with — empty when
/// the harness runs without a `ChatManager`.
pub(super) fn queued_for(
    ctx: &Arc<AppCtx>,
    session_id: &str,
) -> Vec<mainframe_types::chat::QueuedMessageRef> {
    ctx.chat.chat_manager.get_queued_for_chat(session_id)
}

/// The plans the session shows now: its stored step list, and the proposal
/// of each gate still waiting that no surface answered since the snapshot.
pub(super) fn plans_for(
    ctx: &Arc<AppCtx>,
    session_id: &str,
    pending: &[mainframe_types::adapter::ControlRequest],
    keeps_earlier: bool,
) -> Vec<mainframe_types::acp::update::SessionUpdate> {
    let todos = ctx
        .chat
        .chat_manager
        .get_chat(session_id)
        .and_then(|chat| chat.todos);
    let hub = &ctx.chat.facade_hub;
    let pending: Vec<_> = pending
        .iter()
        .filter(|gate| !hub.is_gate_resolved(session_id, &gate.request_id))
        .cloned()
        .collect();
    mainframe_acp::plans::current(todos.as_deref(), &pending, keeps_earlier)
}

/// The rpc ids of the gates this replay redelivers itself, which the hub's
/// buffered-frame drain must not raise a second time.
pub(super) fn redelivered_gate_ids(replay: &mainframe_acp::ResumeReplay) -> Vec<String> {
    let gates = replay.pending_gates.iter();
    gates.map(|gate| rpc_id_string(&gate.request_id)).collect()
}

use super::super::super::facade_conn::FacadeConnection;
use mainframe_acp::rpc;
use mainframe_types::acp::jsonrpc::{JsonRpcRequest, RequestId};
use tracing::error;

/// `check_resume` read the chat before this resume claimed it, so a provider
/// switch in between dropped no claim here. Read once the claim exists, a
/// chat now on another adapter gives the claim up.
pub(super) async fn refuse_moved(
    ctx: &AppCtx,
    connection: &FacadeConnection,
    request: &JsonRpcRequest,
    session_id: Option<&str>,
) -> bool {
    let Some(session_id) = session_id else {
        return false;
    };
    let id = session_id.to_string();
    let stored = ctx.core.db.call(move |db| db.chats.get(&id)).await;
    if !matches!(stored, Ok(Some(chat)) if chat.adapter_id != connection.profile) {
        return false;
    }
    let gone = rpc::session_not_found(session_id);
    connection.send_json(&rpc::error_response(request.id.clone(), gone));
    connection.forget_chat(session_id);
    true
}

/// One `session/resume` delivery that never returned, as its failure path
/// needs it.
pub(super) struct ResumeFailure<'a> {
    pub(super) connection: &'a FacadeConnection,
    pub(super) request_id: Option<RequestId>,
    pub(super) session_id: Option<&'a str>,
    /// Whether the reply already went out — `reset_session` sets it as it
    /// sends, in whichever arm sends it.
    pub(super) replied: bool,
    pub(super) cause: String,
}

/// Answer for a resume whose delivery never returned. The resync sends the
/// client back for a fresh one, which nothing else would: heartbeats are
/// connection-level, so its watchdog sees no gap, and a first attach has not
/// attached yet, so its own gap resume returns early.
///
/// A claim whose reply never went out also owes the client one — its promise
/// is still pending, and it has no other end. Once that reply is on the wire,
/// a second response for that id could only be dropped, and the seeded stream
/// it left behind is the one the client is reading.
pub(super) fn fail_resume(failure: ResumeFailure<'_>) {
    let ResumeFailure {
        connection,
        request_id,
        session_id,
        replied,
        cause,
    } = failure;
    if !replied {
        connection.send_json(&rpc::error_response(
            request_id,
            rpc::internal_error("resume failed"),
        ));
    }
    let Some(session_id) = session_id else {
        error!(%cause, "resume delivery failed with no session to recover");
        return;
    };
    let failures = connection.record_resume_failure(session_id);
    error!(
        %cause,
        session_id,
        failures,
        resync_suppressed = failures > 1,
        "resume delivery failed"
    );
    // The client answers a resync with another resume, so a failure that
    // repeats on the same transcript would loop at round-trip speed. After
    // the first, recovery is left to its gap/reconnect path.
    //
    // Sent directly rather than through the hub's per-session throttle: an
    // unseeded slot has no stream to queue against, and the buffer it does
    // hold is about to be dropped.
    if failures == 1 {
        connection.send_resync(session_id);
    }
    if !replied {
        connection.forget_chat(session_id);
    }
}
