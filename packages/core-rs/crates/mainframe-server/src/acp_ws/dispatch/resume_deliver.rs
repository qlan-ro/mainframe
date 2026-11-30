//! Delivering a resume's replay: the reply, the replay (as turn rows for a
//! connection that opted in), the redelivered gate and the queue snapshot,
//! all behind the freshly seeded stream (`FacadeHub::reset_session`).

use std::sync::Arc;

use mainframe_acp::ResumeReplay;
use mainframe_acp::resume::ResumePort;
use mainframe_types::acp::jsonrpc::JsonRpcResponse;

use crate::ctx::AppCtx;

use super::super::super::facade_conn::FacadeConnection;
use super::super::super::hub::ResumeSeed;
use super::helpers::{queued_for, redelivered_gate_id};
use super::{DeliveryProgress, rows};

pub(super) fn deliver_seed(
    ctx: &Arc<AppCtx>,
    connection: &FacadeConnection,
    session_id: &str,
    response: &JsonRpcResponse,
    replay: &mut ResumeReplay,
    progress: DeliveryProgress,
    row_generation: Option<u64>,
    ports: &dyn ResumePort,
) {
    let queued = queued_for(ctx, session_id);
    let redelivered_gate = redelivered_gate_id(replay);
    let hub = &ctx.chat.facade_hub;
    let (plan, reply, trimmed) = match row_generation
        .map(|generation| rows::prepare(hub, session_id, generation, replay, response, ports))
    {
        Some(rows) => (Some(rows.plan), Some(rows.reply), rows.containers),
        None => (None, None, None),
    };
    let seed = ResumeSeed {
        containers: trimmed.as_deref().unwrap_or(&replay.containers),
        reply: reply.as_ref().unwrap_or(response),
        subagent_preview: plan.is_some(),
        replied: progress.replied,
        completed: progress.completed,
        redelivered_gate: redelivered_gate.as_deref(),
        preview_ids: &replay.preview_ids,
    };
    hub.reset_session(connection, session_id, seed, |conn| {
        let updates = std::mem::take(&mut replay.updates);
        match plan {
            Some(plan) => conn.send_row_replay(session_id, updates, plan),
            None => conn.send_replay(session_id, updates),
        }
        if let (Some(frame), Some(control)) =
            (&replay.pending_permission_request, &replay.pending_gate)
        {
            hub.redeliver_gate(conn, session_id, control, frame);
        }
        // Queue snapshot LAST, and even when empty: resume is the
        // reconnecting client's only stale-queued-turn eviction.
        conn.send_json(&mainframe_acp::queue_state_notification(session_id, queued));
    });
}
