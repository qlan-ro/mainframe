use std::collections::HashSet;
use std::sync::Mutex;

use mainframe_types::acp::extensions::{HistoryWindow, MAINFRAME_META_NAMESPACE, RevisionCursor};
use mainframe_types::acp::jsonrpc::JsonRpcResponse;
use mainframe_types::acp::update::SessionUpdate;
use mainframe_types::adapter::ControlRequest;
use mainframe_types::display::{DisplayMessage, StreamingLeafKind};
use mainframe_types::sync::LockExt as _;
use serde_json::json;

use super::{ReplayCursor, ReplayRequest, ResumeOptions, ResumePort, ResumeReplay};
use crate::{
    EncodedItem, ReplayPlan, RevisionLog, SessionState, encoder, history_window, replay_previews,
    rpc,
};

#[path = "windowed_selection.rs"]
mod selection;
use selection::Selection;

pub(super) struct SnapshotView<'a> {
    pub messages: &'a [DisplayMessage],
    pub streaming: Option<StreamingLeafKind>,
}

pub(super) async fn dispatch(
    request: ReplayRequest,
    port: &dyn ResumePort,
    log: Option<(&Mutex<RevisionLog>, RevisionCursor)>,
    options: ResumeOptions,
) -> (JsonRpcResponse, ResumeReplay) {
    let id = request.id.clone();
    let refuse = |error| (rpc::error_response(id, error), ResumeReplay::default());
    let window = match history_window::parse_window(request.meta.as_ref()) {
        Ok(window) => window,
        Err(err) => return refuse(rpc::invalid_params(&err.to_string())),
    };
    let session_id = request.session_id.clone();
    let read = port.read_snapshot(
        &session_id,
        Box::new(move |messages, streaming, pending| {
            let snapshot = SnapshotView {
                messages,
                streaming,
            };
            prepare(request, window, snapshot, pending, log, options)
        }),
    );
    let (response, mut replay) = match read.await {
        Ok(reply) => reply,
        Err(error) => return refuse(error),
    };
    let state = super::running_state(port, &session_id, &replay.pending_gates);
    replay.updates.push(state);
    (response, replay)
}

fn prepare(
    request: ReplayRequest,
    window: HistoryWindow,
    snapshot: SnapshotView<'_>,
    pending: Vec<ControlRequest>,
    log: Option<(&Mutex<RevisionLog>, RevisionCursor)>,
    options: ResumeOptions,
) -> (JsonRpcResponse, ResumeReplay) {
    let deferred = defers_seed(&request.from, options);
    if !deferred {
        seed_log(
            log.as_ref().map(|(log, _)| *log),
            &snapshot,
            &request.session_id,
        );
    }
    // Copied here, inside the read the reply is built from, so the caller's
    // later seed describes exactly what this reply sent.
    let seed_copy = (deferred
        && log
            .as_ref()
            .is_some_and(|(log, _)| !log.lock_recover().is_seeded()))
    .then(|| super::SeedCopy {
        messages: snapshot.messages.to_vec(),
        streaming: snapshot.streaming,
    });
    let started = std::time::Instant::now();
    let selection = Selection::new(
        &snapshot,
        &request.from,
        &window,
        log.as_ref().map(|(log, _)| *log),
        options.result_previews,
    );
    let history = selection.history.clone();
    let fallback = selection.fallback;
    let floor_position = selection.start;
    let mut replay = prepare_replay(selection, pending, options);
    replay.seed_copy = seed_copy;
    replay.oldest_cut = oldest_cut(&replay, snapshot.messages, &request.from, &window, options);
    let mut meta = super::resume_meta(
        replay.updates.len(),
        fallback,
        log.as_ref().map(|(_, boundary)| boundary),
    );
    meta[MAINFRAME_META_NAMESPACE]["history"] = json!(history);
    let response = rpc::success_response(request.id, json!({ "_meta": meta }));
    tracing::info!(
        chat_id = request.session_id,
        window_size = replay.containers.len() - floor_position,
        floor_position,
        has_more = history.has_more,
        encode_ms = started.elapsed().as_secs_f64() * 1000.0,
        "prepared transcript window"
    );
    (response, replay)
}

/// Whether anyone reads this replay's row edges: a turn-rows connection, or
/// any connection a first window (the one a stored tail is made from) is
/// later restored for.
fn reads_row_edges(from: &ReplayCursor, window: &HistoryWindow, options: ResumeOptions) -> bool {
    options.turn_rows || (*from == ReplayCursor::Start && window.floor_item_id.is_none())
}

/// Where the oldest row starts in its turn, counted against the first id a
/// rows client is sent (cards cut), as a history page counts it: an item
/// budget can cut inside a container. Only a full replay sends rows; an
/// incremental one sends changed items. Nothing is encoded unless someone
/// reads the edges ([`reads_row_edges`]).
fn oldest_cut(
    replay: &ResumeReplay,
    messages: &[DisplayMessage],
    from: &ReplayCursor,
    window: &HistoryWindow,
    options: ResumeOptions,
) -> crate::turn_rows::EdgeCut {
    if replay.incremental || !reads_row_edges(from, window, options) {
        return Default::default();
    }
    let first = replay
        .containers
        .iter()
        .enumerate()
        .filter(|(_, items)| !items.is_empty())
        .find_map(|(at, items)| {
            let mut items = items.clone();
            encoder::trim_subagent_steps(&mut items);
            items.first().map(|item| (at, item.id().to_string()))
        });
    let Some((at, id)) = first else {
        return Default::default();
    };
    crate::turn_rows::edges(messages, (at, &id), None, true).before
}

/// Only a resume that never reads the log can leave it unseeded: a revision
/// cursor is planned against the log's items and container positions.
fn defers_seed(from: &ReplayCursor, options: ResumeOptions) -> bool {
    options.defer_log_seed && !matches!(from, ReplayCursor::Revision(_))
}

fn seed_log(log: Option<&Mutex<RevisionLog>>, snapshot: &SnapshotView<'_>, chat_id: &str) {
    let Some(log) = log else {
        return;
    };
    let mut log = log.lock_recover();
    if log.is_seeded() {
        return;
    }
    let started = std::time::Instant::now();
    log.seed_containers(&encoder::encode_containers(
        snapshot.messages,
        snapshot.streaming,
    ));
    tracing::info!(
        chat_id,
        seed_ms = started.elapsed().as_secs_f64() * 1000.0,
        "seeded transcript revision log"
    );
}

fn prepare_replay(
    selection: Selection,
    pending: Vec<ControlRequest>,
    options: ResumeOptions,
) -> ResumeReplay {
    let Selection {
        containers,
        start,
        plan,
        ..
    } = selection;
    let items: Vec<_> = containers.iter().flatten().cloned().collect();
    let preview_ids = if options.result_previews {
        replay_previews::preview_ids(&containers)
    } else {
        Default::default()
    };
    let mut state = SessionState::new();
    state.set_previews(preview_ids.clone());
    let incremental = matches!(plan, ReplayPlan::Incremental(_));
    let updates = match plan {
        ReplayPlan::Incremental(updates) => preview_updates(updates, &items, &preview_ids),
        ReplayPlan::Full => state.diff(&items),
    };
    let mut aligned = vec![Vec::new(); start];
    aligned.extend(containers);
    ResumeReplay {
        updates,
        items,
        containers: aligned,
        preview_ids,
        pending_gates: pending,
        incremental,
        ..ResumeReplay::default()
    }
}

fn preview_updates(
    updates: Vec<SessionUpdate>,
    items: &[EncodedItem],
    previews: &HashSet<String>,
) -> Vec<SessionUpdate> {
    updates
        .into_iter()
        .map(|update| {
            if let SessionUpdate::ToolCallUpdate(tool) = &update
                && previews.contains(&tool.tool_call_id)
                && let Some(item) = items.iter().find(|item| item.id() == tool.tool_call_id)
            {
                return crate::session_state::updates::create_update(
                    &replay_previews::preview_item(item),
                );
            }
            update
        })
        .collect()
}
