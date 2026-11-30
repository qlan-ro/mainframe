use std::sync::Arc;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use mainframe_acp::resume::ResumePort;
use mainframe_acp::revision_log::RevisionLog;
use mainframe_acp::{ResumeOptions, ResumeReplay, rpc};
use mainframe_types::acp::extensions::RevisionCursor;
use mainframe_types::acp::jsonrpc::{JsonRpcOutcome, JsonRpcRequest, JsonRpcResponse, RequestId};

use crate::ctx::AppCtx;

use super::super::facade_conn::{FacadeConnection, SessionLockWait};
use super::super::hub::ResumeSeed;
use super::params_session_id;
#[path = "resume_helpers.rs"]
mod helpers;
#[path = "resume_prepare.rs"]
mod prepare;
#[path = "resume_rows.rs"]
mod rows;
#[path = "resume_seed.rs"]
mod seed;
use helpers::{ResumeFailure, fail_resume, queued_for, redelivered_gate_id};
use prepare::prepare_resume;

pub(super) fn start_resume(
    request: JsonRpcRequest,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
    ports: Arc<dyn ResumePort>,
) {
    if connection.is_windowed_history_opted_in()
        && let Err(err) = mainframe_acp::history_window::parse_window(
            request
                .params
                .as_ref()
                .and_then(|params| params.get("_meta")),
        )
    {
        connection.send_json(&rpc::error_response(
            request.id,
            rpc::invalid_params(&err.to_string()),
        ));
        return;
    }
    let session_id = params_session_id(request.params.as_ref());
    let (revision_log, resume_boundary) = session_id
        .as_deref()
        .and_then(|id| crate::chat_viewers::begin_facade_resume(ctx, connection, id))
        .map_or((None, None), |(log, boundary)| (Some(log), Some(boundary)));
    // Queued here, on the socket loop, so arrival order is acquisition order.
    let wait = session_id
        .as_deref()
        .map(|id| connection.enqueue_prompt_lock(id));
    let task = ResumeTask {
        request_id: request.id.clone(),
        request,
        session_id,
        ctx: Arc::clone(ctx),
        connection: Arc::clone(connection),
        ports,
        revision_log,
        resume_boundary,
    };
    tokio::spawn(task.run(wait));
}

struct DeliveryProgress {
    /// Set the moment the reply goes out, so the failure path below knows
    /// whether the client's promise has settled without asking the session
    /// map — which a concurrent detach or `ChatEnded` can empty.
    replied: Arc<AtomicBool>,
    /// Set the moment `replay_complete` goes out (`reset_session`, both
    /// arms) — `fail_resume` reads this alongside `replied` to know whether
    /// IT still owes the client the closing marker.
    completed: Arc<AtomicBool>,
}

struct ResumeTask {
    request: JsonRpcRequest,
    request_id: Option<RequestId>,
    session_id: Option<String>,
    ctx: Arc<AppCtx>,
    connection: Arc<FacadeConnection>,
    ports: Arc<dyn ResumePort>,
    /// The chat's revision log, from `begin_resume` — `None`
    /// for a connection that did not opt into revision cursors.
    revision_log: Option<Arc<Mutex<RevisionLog>>>,
    /// `begin_resume`'s pre-snapshot boundary for `revision_log` — carried
    /// into the reply's `cursor` untouched.
    resume_boundary: Option<RevisionCursor>,
}

impl ResumeTask {
    fn reclaim_window(&mut self) {
        if !self.connection.is_windowed_history_opted_in()
            || !self
                .session_id
                .as_deref()
                .is_some_and(|id| self.connection.is_attached(id))
        {
            return;
        }
        let current = self
            .session_id
            .as_deref()
            .and_then(|id| self.ctx.chat.facade_hub.begin_resume(&self.connection, id));
        (self.revision_log, self.resume_boundary) =
            current.map_or((None, None), |(log, boundary)| (Some(log), Some(boundary)));
    }

    async fn run(mut self, wait: Option<SessionLockWait>) {
        let _guard = match wait {
            Some(wait) => Some(wait.guard().await),
            None => None,
        };
        self.reclaim_window();
        let ResumeTask {
            request,
            request_id,
            session_id,
            ctx,
            connection,
            ports,
            revision_log,
            resume_boundary,
        } = self;
        let claimed = session_id.clone();
        let (task_ctx, task_conn) = (Arc::clone(&ctx), Arc::clone(&connection));
        let replied = Arc::new(AtomicBool::new(false));
        let completed = Arc::new(AtomicBool::new(false));
        let task_progress = DeliveryProgress {
            replied: Arc::clone(&replied),
            completed: Arc::clone(&completed),
        };
        // `reset_session` is the only exit from `AwaitingSeed`, so a panic on
        // the way to it would leave this session buffering every event for
        // the connection's remaining life, silently. Run it as its own task
        // so `fail_resume` can answer for it.
        let delivery = tokio::spawn(async move {
            // Paired here, not threaded as two parameters, so the reply
            // cursor can never drift from the log it was planned against.
            let log = DeliveryLog::new(revision_log, resume_boundary);
            deliver_resume(
                request,
                session_id,
                &task_ctx,
                &task_conn,
                &ports,
                log,
                task_progress,
            )
            .await;
        });
        if let Err(err) = delivery.await {
            fail_resume(ResumeFailure {
                connection: &connection,
                request_id,
                session_id: claimed.as_deref(),
                replied: replied.load(Ordering::Relaxed),
                completed: completed.load(Ordering::Relaxed),
                cause: err.to_string(),
            });
        }
    }
}

/// The chat's revision log with `begin_resume`'s pre-snapshot boundary: one
/// value, so the reply cursor cannot drift from the planned-against log. The
/// log is owned, so it can be seeded once the reply is out.
struct DeliveryLog {
    log: Option<Arc<Mutex<RevisionLog>>>,
    boundary: Option<RevisionCursor>,
}

impl DeliveryLog {
    fn new(log: Option<Arc<Mutex<RevisionLog>>>, boundary: Option<RevisionCursor>) -> Self {
        Self { log, boundary }
    }
}

fn resume_options(connection: &FacadeConnection) -> ResumeOptions {
    let windowed_history = connection.is_windowed_history_opted_in();
    ResumeOptions {
        result_previews: connection.is_replay_result_previews_opted_in(),
        windowed_history,
        // The reply goes out first; the log is seeded behind it (`resume_seed.rs`).
        defer_log_seed: windowed_history,
    }
}

async fn deliver_resume(
    request: JsonRpcRequest,
    session_id: Option<String>,
    ctx: &Arc<AppCtx>,
    connection: &Arc<FacadeConnection>,
    ports: &Arc<dyn ResumePort>,
    log: DeliveryLog,
    progress: DeliveryProgress,
) {
    let options = resume_options(connection);
    let mut prepared = mainframe_adapter_api::transcript_lookup::scope(prepare_resume(
        request,
        session_id.as_deref(),
        ctx,
        ports.as_ref(),
        log.log.as_deref().zip(log.boundary),
        options,
    ))
    .await;

    let (Some(session_id), JsonRpcOutcome::Result { .. }) =
        (&session_id, &prepared.response.outcome)
    else {
        reject_resume(connection, session_id.as_deref(), &prepared.response);
        progress.replied.store(true, Ordering::Relaxed);
        return;
    };

    deliver_seed(
        ctx,
        connection,
        session_id,
        &prepared.response,
        &mut prepared.replay,
        progress,
    );
    connection.clear_resume_failures(session_id);
    prepared.complete_history(ctx, session_id, options.windowed_history);
    // A cache hit leaves the log unseeded on purpose; only a resume that read
    // the transcript has the work to do.
    if !prepared.from_cache
        && let (Some(log), Some(copy)) = (log.log, prepared.replay.seed_copy.take())
    {
        seed::seed_after_reply(log, copy, session_id.clone());
    }
    if !prepared.from_cache {
        ctx.chat.facade_hub.persist_resume(
            Arc::clone(&ctx.chat.chat_manager),
            prepared.cache_request,
            prepared.response,
            prepared.replay,
            options,
            prepared.cache_validation,
        );
    }
}

fn reject_resume(
    connection: &FacadeConnection,
    session_id: Option<&str>,
    response: &JsonRpcResponse,
) {
    connection.send_json(response);
    if let Some(session_id) = session_id {
        connection.forget_chat(session_id);
    }
}

fn deliver_seed(
    ctx: &Arc<AppCtx>,
    connection: &FacadeConnection,
    session_id: &str,
    response: &JsonRpcResponse,
    replay: &mut ResumeReplay,
    progress: DeliveryProgress,
) {
    let queued = queued_for(ctx, session_id);
    let redelivered_gate = redelivered_gate_id(replay);
    let hub = &ctx.chat.facade_hub;
    let mut rows = connection
        .is_turn_rows_opted_in()
        .then(|| rows::prepare(hub, session_id, replay));
    let trimmed = rows.as_mut().and_then(|rows| rows.containers.take());
    let seed = ResumeSeed {
        containers: trimmed.as_deref().unwrap_or(&replay.containers),
        reply: response,
        replied: progress.replied,
        completed: progress.completed,
        redelivered_gate: redelivered_gate.as_deref(),
        preview_ids: &replay.preview_ids,
    };
    hub.reset_session(connection, session_id, seed, |conn| {
        let updates = std::mem::take(&mut replay.updates);
        match rows {
            Some(rows) => conn.send_row_replay(session_id, updates, rows.plan),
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

#[cfg(test)]
#[path = "resume_tests.rs"]
mod tests;
