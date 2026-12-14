//! Resume always includes current plans. Only a history replay closes child and root streams.

use std::sync::Arc;

use mainframe_acp::{OptInNotification, ResumeReplay};
use mainframe_types::acp::jsonrpc::JsonRpcResponse;
use mainframe_types::acp::update::{ReplayComplete, SessionUpdate};
use mainframe_types::chat::QueuedMessageRef;

use crate::ctx::AppCtx;

use super::super::super::facade_conn::FacadeConnection;
use super::super::super::hub::{AfterReply, ResumeSeed};
use super::helpers::{plans_for, queued_for, redelivered_gate_id};
use super::{DeliveryProgress, rows};

pub(super) fn deliver_seed(
    ctx: &Arc<AppCtx>,
    connection: &FacadeConnection,
    session_id: &str,
    response: &JsonRpcResponse,
    replay: &mut ResumeReplay,
    progress: DeliveryProgress,
    row_source: Option<rows::RowSource<'_>>,
) {
    let queued = queued_for(ctx, session_id);
    let history = progress.replays_history;
    let keeps_earlier = !history || replay.incremental;
    let plans = plans_for(ctx, session_id, replay.pending_gate.as_ref(), keeps_earlier);
    let redelivered_gate = redelivered_gate_id(replay);
    let hub = &ctx.chat.facade_hub;
    let row_source = row_source.filter(|_| history);
    let (plan, reply, trimmed) =
        match row_source.map(|source| rows::prepare(hub, session_id, source, replay, response)) {
            Some(rows) => (Some(rows.plan), Some(rows.reply), rows.containers),
            None => (None, None, None),
        };
    let mut updates = std::mem::take(&mut replay.updates);
    let state = take_state(&mut updates);
    let seed = ResumeSeed {
        containers: trimmed.as_deref().unwrap_or(&replay.containers),
        reply: reply.as_ref().unwrap_or(response),
        subagent_preview: plan.is_some(),
        replied: progress.replied,
        after_reply: Some(after_reply(ctx, session_id, replay, queued)),
        redelivered_gate: redelivered_gate.as_deref(),
        preview_ids: &replay.preview_ids,
        partial_list: replay.partial_list,
    };
    hub.reset_session(connection, session_id, seed, |conn| {
        if history {
            conn.begin_child_replay(session_id);
            match plan {
                Some(plan) => conn.send_row_replay(session_id, updates, plan),
                None => conn.send_replay(session_id, updates),
            }
        }
        finish_resume(conn, session_id, plans, history, state);
    });
}

fn finish_resume(
    conn: &FacadeConnection,
    session_id: &str,
    plans: Vec<SessionUpdate>,
    history: bool,
    state: Option<SessionUpdate>,
) {
    for update in plans {
        conn.send_update(session_id, update);
    }
    if history {
        conn.finish_child_replay(session_id);
        conn.send_update(
            session_id,
            SessionUpdate::ReplayComplete(ReplayComplete::default()),
        );
    }
    if let Some(state) = state {
        conn.send_update(session_id, state);
    }
}

fn take_state(updates: &mut Vec<SessionUpdate>) -> Option<SessionUpdate> {
    matches!(updates.last(), Some(SessionUpdate::StateUpdate(_)))
        .then(|| updates.pop())
        .flatten()
}

/// What follows the reply: ACP sends pending permission requests after
/// `replay_complete`. An opted-in client then gets compaction progress and
/// the queue snapshot, last and even when empty, as its only stale-queued-turn
/// eviction.
fn after_reply<'a>(
    ctx: &'a AppCtx,
    session_id: &'a str,
    replay: &'a ResumeReplay,
    queued: Vec<QueuedMessageRef>,
) -> AfterReply<'a> {
    Box::new(move |conn| {
        let hub = &ctx.chat.facade_hub;
        if let Some(control) = &replay.pending_gate {
            hub.redeliver_gate(conn, session_id, control);
        }
        conn.send_opted_in(
            OptInNotification::Compaction,
            &mainframe_acp::compaction_notification(
                session_id,
                hub.compaction_progress(session_id),
            ),
        );
        conn.send_opted_in(
            OptInNotification::QueueState,
            &mainframe_acp::queue_state_notification(session_id, queued),
        );
    })
}
