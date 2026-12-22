use std::collections::HashSet;
use std::sync::Mutex;

use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::acp::extensions::RevisionCursor as WireRevisionCursor;
use mainframe_types::acp::jsonrpc::{
    JsonRpcErrorObject, JsonRpcRequest, JsonRpcResponse, RequestId,
};
use mainframe_types::acp::session::{ResumeSessionRequest, ResumeSessionResponse};
use mainframe_types::acp::update::{
    IdleStateUpdate, RunningStateUpdate, SessionState as WireSessionState, SessionUpdate,
};
use mainframe_types::adapter::ControlRequest;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[cfg(test)]
use crate::encoder;
use crate::encoder::EncodedItem;
use crate::replay_previews;
use crate::revision_log::RevisionLog;
use crate::rpc;
use crate::session_state::SessionState;

pub mod persisted;
mod seed_copy;
pub use seed_copy::SeedCopy;
mod legacy;
mod revision;
mod state_only;
mod windowed;

pub use mainframe_types::BoxFuture;
/// The cursor `ResumeSessionRequest.replayFrom` carries. `Start` is ACP's
/// full replay; the custom types start with `_` as ACP requires. `Item`
/// resumes after the named stable item; `Revision` names a server-issued
/// epoch/revision boundary, resolved against the chat's `RevisionLog` when
/// there is one and otherwise answered with a full replay.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all_fields = "camelCase")]
pub enum ReplayCursor {
    #[serde(rename = "start")]
    Start,
    #[serde(rename = "_mainframe.dev/item")]
    Item { item_id: String },
    #[serde(rename = "_mainframe.dev/revision")]
    Revision(WireRevisionCursor),
}

/// `replayFrom` as a cursor: absent or null asks for no history; a type this
/// connection may not use, or a malformed one, is an invalid-params error.
pub fn parse_replay_from(
    replay_from: Option<&Value>,
    revision_cursors: bool,
) -> Result<Option<ReplayCursor>, JsonRpcErrorObject> {
    let Some(value) = replay_from.filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    match serde_json::from_value::<ReplayCursor>(value.clone()) {
        Ok(ReplayCursor::Revision(_)) if !revision_cursors => Err(rpc::invalid_params(
            "replayFrom type _mainframe.dev/revision was not negotiated",
        )),
        Ok(cursor) => Ok(Some(cursor)),
        Err(err) => Err(rpc::invalid_params(&format!(
            "unsupported replayFrom: {err}"
        ))),
    }
}

pub use mainframe_types::resume::ResumeSnapshot;

mod port;
pub use port::{MessageReader, ResumePort, SnapshotReader, SnapshotReply, with_messages};

mod replay_types;
pub use replay_types::{ItemCount, ResumeReplay, set_item_count};

/// Per-connection choices a `session/resume` honors.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ResumeOptions {
    /// The connection opted into replay result previews: a full replay sends
    /// tool results older than the newest
    /// [`crate::replay_previews::FULL_RESULT_CONTAINERS`] containers as previews.
    pub result_previews: bool,
    pub windowed_history: bool,
    /// A windowed first replay skips seeding the revision log and hands back a
    /// `SeedCopy`; a revision-cursor resume still seeds, its plan reads the log.
    pub defer_log_seed: bool,
    /// The connection opted into turn rows: a full windowed replay counts
    /// where its oldest row starts in its turn (`ResumeReplay::oldest_cut`).
    /// A first window counts it regardless, since a stored tail made from it
    /// may be restored for such a connection later.
    pub turn_rows: bool,
}

pub async fn dispatch_resume(
    request: JsonRpcRequest,
    port: &dyn ResumePort,
    revision_log: Option<(&Mutex<RevisionLog>, WireRevisionCursor)>,
) -> (JsonRpcResponse, ResumeReplay) {
    dispatch_resume_with(request, port, revision_log, ResumeOptions::default()).await
}

pub async fn dispatch_resume_with(
    request: JsonRpcRequest,
    port: &dyn ResumePort,
    revision_log: Option<(&Mutex<RevisionLog>, WireRevisionCursor)>,
    options: ResumeOptions,
) -> (JsonRpcResponse, ResumeReplay) {
    let id = request.id.clone();
    let (resume, from) = match parse_resume_params(request) {
        Ok(parsed) => parsed,
        Err(response) => return (response, ResumeReplay::default()),
    };
    let Some(from) = from else {
        return state_only::dispatch(id, resume, port, revision_log).await;
    };
    let windowed = options.windowed_history && !matches!(from, ReplayCursor::Item { .. });
    let request = ReplayRequest {
        id,
        session_id: resume.session_id,
        from,
        meta: resume.meta,
    };
    if windowed {
        return windowed::dispatch(request, port, revision_log, options).await;
    }
    legacy::dispatch(request, port, revision_log, options).await
}

/// A `session/resume` that asks for history, its cursor parsed.
struct ReplayRequest {
    id: Option<RequestId>,
    session_id: String,
    from: ReplayCursor,
    meta: Option<Value>,
}

/// `Err` carries the ready error response — the caller only needs to pair
/// it with an empty replay, never re-derive `id` or the error shape.
fn parse_resume_params(
    request: JsonRpcRequest,
) -> Result<(ResumeSessionRequest, Option<ReplayCursor>), JsonRpcResponse> {
    let id = request.id;
    let refuse = |error| rpc::error_response(id.clone(), error);
    let params = request
        .params
        .ok_or_else(|| refuse(rpc::invalid_params("session/resume requires params")))?;
    let resume: ResumeSessionRequest = serde_json::from_value(params)
        .map_err(|err| refuse(rpc::invalid_params(&err.to_string())))?;
    let from = parse_replay_from(resume.replay_from.as_ref(), true).map_err(refuse)?;
    Ok((resume, from))
}

/// The replay's closing `state_update`: `running` carries the daemon's
/// recorded turn start (never a per-connection `now`), `requires_action` the
/// same while a `pending` gate holds the turn, `idle` clears it.
fn running_state(
    port: &dyn ResumePort,
    session_id: &str,
    pending: &[ControlRequest],
) -> SessionUpdate {
    let gated = pending
        .iter()
        .any(|gate| !port.gate_runs_apart(session_id, gate));
    let running = port
        .is_running(session_id)
        .then(|| RunningStateUpdate::started_at(port.turn_started_at_ms(session_id)));
    match running {
        Some(running) if gated => {
            SessionUpdate::StateUpdate(WireSessionState::RequiresAction(running))
        }
        running => turn_state_update(running),
    }
}

fn turn_state_update(running: Option<RunningStateUpdate>) -> SessionUpdate {
    SessionUpdate::StateUpdate(if let Some(running) = running {
        WireSessionState::Running(running)
    } else {
        WireSessionState::Idle(IdleStateUpdate::default())
    })
}

fn success_response(
    id: Option<RequestId>,
    item_count: usize,
    full_replay: bool,
    cursor: Option<&WireRevisionCursor>,
) -> JsonRpcResponse {
    let response = ResumeSessionResponse {
        config_options: None,
        available_commands: None,
        meta: Some(resume_meta(item_count, full_replay, cursor)),
    };
    let result = serde_json::to_value(response).unwrap_or(Value::Null);
    rpc::success_response(id, result)
}

fn resume_meta(item_count: usize, full_replay: bool, cursor: Option<&WireRevisionCursor>) -> Value {
    let mut ns = serde_json::Map::new();
    ns.insert("itemCount".into(), serde_json::json!(item_count));
    if full_replay {
        ns.insert("fullReplay".into(), Value::Bool(true));
    }
    if let Some(cursor) = cursor {
        ns.insert("cursor".into(), serde_json::json!(cursor));
    }
    serde_json::json!({ MAINFRAME_META_NAMESPACE: ns })
}

enum ResolvedCursor {
    Start,
    Found(usize),
    /// Cursor absent from the current item sequence — either never seen or
    /// pre-compaction; both full-replay.
    Unknown,
}

fn resolve_cursor(items: &[EncodedItem], from: &ReplayCursor) -> ResolvedCursor {
    match from {
        ReplayCursor::Start => ResolvedCursor::Start,
        ReplayCursor::Item { item_id } => items
            .iter()
            .position(|item| item.id() == item_id)
            .map_or(ResolvedCursor::Unknown, ResolvedCursor::Found),
        // No log can serve it (the connection never opted in, or the log's
        // plan was a full replay): a full replay, not a request error.
        ReplayCursor::Revision(_) => ResolvedCursor::Unknown,
    }
}

/// Replay via [`SessionState::diff`] against a fresh state: items up to and
/// including the cursor are fed once (seeding them as "already known") and
/// discarded, so the collected diff creates only the items after it — full
/// frames, since a resume has no prior wire state to delta against.
fn replay(
    items: &[EncodedItem],
    resolved: ResolvedCursor,
    previews: &HashSet<String>,
) -> (Vec<SessionUpdate>, bool) {
    let mut state = SessionState::new();
    state.set_previews(previews.clone());
    match resolved {
        ResolvedCursor::Start => (state.diff(items), false),
        ResolvedCursor::Found(cursor_idx) => {
            state.diff(&items[..=cursor_idx]);
            (state.diff(items), false)
        }
        ResolvedCursor::Unknown => (state.diff(items), true),
    }
}

#[cfg(test)]
#[path = "resume_tests.rs"]
mod tests;
