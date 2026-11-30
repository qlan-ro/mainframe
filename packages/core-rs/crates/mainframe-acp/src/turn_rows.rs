//! Turn-grouped rows (#467): the same create frames the item stream sends,
//! grouped by the turn their `_meta["_mainframe.dev"].turn` names, for a
//! connection that opted into `turnRows`.
//!
//! Rows are built from the frames a replay or page already produced, after
//! result previews and before lazy image references and compression, so a
//! row's items are byte for byte the frames an item client receives. Two
//! things differ from the item stream, both only for rows clients:
//!
//! - a sub-agent card carries its last [`SUBAGENT_PREVIEW_STEPS`] steps
//!   ([`trim`]), the same live and reopened;
//! - each row has a state ([`stamp`]): running or ended, how it ended, and
//!   whether it needs the user. The facade hub supplies the values (it knows
//!   the run state and the open gates); this module stays pure.
//!
//! [`SUBAGENT_PREVIEW_STEPS`]: crate::encoder::SUBAGENT_PREVIEW_STEPS

use std::collections::HashSet;

use mainframe_types::acp::extensions::{
    MAINFRAME_META_NAMESPACE, TURN_ROWS_METHOD, TURN_UPDATE_METHOD, TurnItemMeta, TurnOrigin,
    TurnRole, TurnRow, TurnRowState, TurnRowsParams, TurnUpdateParams,
};
use mainframe_types::acp::jsonrpc::JsonRpcNotification;
use mainframe_types::acp::update::SessionUpdate;
use serde_json::Value;

use crate::encoder::EncodedItem;
use crate::encoder::trim_subagent_steps;

#[path = "turn_rows_batches.rs"]
mod batches;
pub use batches::{row_batches, row_frames};
#[path = "turn_rows_window.rs"]
mod window;
pub use window::{Edges, edges};

/// The item a create frame describes, and its meta, if it is an item frame.
fn item_frame(update: &SessionUpdate) -> Option<(&str, Option<&Value>)> {
    match update {
        SessionUpdate::UserMessage(upsert)
        | SessionUpdate::AgentMessage(upsert)
        | SessionUpdate::AgentThought(upsert) => Some((
            upsert.message_id.as_str(),
            upsert.meta.as_ref().and_then(Option::as_ref),
        )),
        SessionUpdate::ToolCallUpdate(tool) => Some((
            tool.tool_call_id.as_str(),
            tool.meta.as_ref().and_then(Option::as_ref),
        )),
        _ => None,
    }
}

fn marks_earlier(item: &EncodedItem) -> bool {
    let meta = match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta,
    };
    meta.as_ref()
        .and_then(|meta| meta.get(MAINFRAME_META_NAMESPACE))
        .and_then(|ns| ns.get("subagentEarlierSteps"))
        == Some(&Value::Bool(true))
}

/// The turn stamp an item frame carries.
pub fn turn_of(update: &SessionUpdate) -> Option<TurnItemMeta> {
    let (_, meta) = item_frame(update)?;
    serde_json::from_value(meta?.get(MAINFRAME_META_NAMESPACE)?.get("turn")?.clone()).ok()
}

/// Group `updates` (a replay or page, in order) into rows, and hand back the
/// frames that are no item (the closing `state_update`) in order. A frame
/// without a stamp joins the row before it. Every row starts ended; [`stamp`]
/// sets the state.
pub fn group(updates: Vec<SessionUpdate>) -> (Vec<TurnRow>, Vec<SessionUpdate>) {
    let mut rows: Vec<TurnRow> = Vec::new();
    let mut prompted: Vec<bool> = Vec::new();
    let mut rest = Vec::new();
    for update in updates {
        if item_frame(&update).is_none() {
            rest.push(update);
            continue;
        }
        let turn = turn_of(&update);
        let opens = match (&turn, rows.last()) {
            (Some(turn), Some(row)) => row.turn_id != turn.id,
            (_, None) => true,
            (None, Some(_)) => false,
        };
        if opens {
            rows.push(TurnRow {
                turn_id: turn.as_ref().map_or_else(String::new, |t| t.id.clone()),
                origin: TurnOrigin::Leading,
                items: Vec::new(),
                items_before: None,
                items_after: None,
                state: TurnRowState::ended(),
            });
            prompted.push(false);
        }
        if let (Some(turn), Some(flag)) = (&turn, prompted.last_mut()) {
            *flag |= turn.role == TurnRole::Prompt && turn.part == 0;
        }
        if let Some(row) = rows.last_mut() {
            row.items.push(update);
        }
    }
    for (row, prompted) in rows.iter_mut().zip(prompted) {
        if prompted {
            row.origin = TurnOrigin::Prompt;
        }
    }
    (rows, rest)
}

/// What the hub knows of the transcript's last turn when it sends rows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowStamp {
    /// The transcript's last turn: the one that can be running.
    pub last_turn: Option<String>,
    /// That turn's state; every other row is ended.
    pub state: TurnRowState,
}

/// Stamp every row's state: the last turn's from `stamp`, the rest ended.
/// A row whose prompt was not sent but which starts inside the window
/// (`items_before`) still began at a prompt.
pub fn stamp(rows: &mut [TurnRow], stamp: &RowStamp) {
    for row in rows {
        row.state = if stamp.last_turn.as_deref() == Some(row.turn_id.as_str()) {
            stamp.state.clone()
        } else {
            TurnRowState::ended()
        };
        if row.items_before.is_some_and(|before| before > 0) {
            row.origin = TurnOrigin::Prompt;
        }
    }
}

/// The turn of the transcript's last stamped item, from a per-container
/// encoding of the whole transcript (or of its newest window).
pub fn last_turn_id(containers: &[Vec<EncodedItem>]) -> Option<String> {
    containers
        .iter()
        .rev()
        .flat_map(|items| items.iter().rev())
        .find_map(crate::encoder::turns::stamp_of)
        .map(|turn| turn.id)
}

/// The turns `updates` touch, in first-seen order.
pub fn touched_turns(updates: &[SessionUpdate]) -> Vec<String> {
    let mut seen = HashSet::new();
    updates
        .iter()
        .filter_map(turn_of)
        .map(|turn| turn.id)
        .filter(|id| seen.insert(id.clone()))
        .collect()
}

/// What [`trim`] took out of the containers.
#[derive(Debug, Default)]
pub struct Trimmed {
    dropped: HashSet<String>,
    earlier: HashSet<String>,
}

/// Cut every sub-agent card in `containers` to its last steps, in place.
pub fn trim(containers: &mut [Vec<EncodedItem>]) -> Trimmed {
    let mut trimmed = Trimmed::default();
    for items in containers.iter_mut() {
        let before: Vec<String> = items.iter().map(|item| item.id().to_string()).collect();
        trim_subagent_steps(items);
        if items.len() == before.len() {
            continue;
        }
        let kept: HashSet<&str> = items.iter().map(EncodedItem::id).collect();
        trimmed.dropped.extend(
            before
                .iter()
                .filter(|id| !kept.contains(id.as_str()))
                .cloned(),
        );
        trimmed.earlier.extend(
            items
                .iter()
                .filter(|item| marks_earlier(item))
                .map(|item| item.id().to_string()),
        );
    }
    trimmed
}

/// Make the create frames of a full replay match containers [`trim`] cut:
/// drop the frames of the dropped steps, and mark each card that held more.
pub fn trim_updates(updates: &mut Vec<SessionUpdate>, trimmed: &Trimmed) {
    if trimmed.dropped.is_empty() {
        return;
    }
    updates.retain(|update| {
        item_frame(update).is_none_or(|(id, _)| !trimmed.dropped.contains(id))
    });
    for update in updates.iter_mut() {
        let meta = match update {
            SessionUpdate::ToolCallUpdate(tool) if trimmed.earlier.contains(&tool.tool_call_id) => {
                &mut tool.meta
            }
            _ => continue,
        };
        let merged = crate::stream::merge_namespace(
            meta.clone().flatten(),
            serde_json::json!({ "subagentEarlierSteps": true }),
        );
        *meta = Some(Some(merged));
    }
}

/// Rows packed for a history response, each field as the result type names it.
#[derive(Debug, Default)]
pub struct PackedRows {
    pub rows: Option<Vec<TurnRow>>,
    pub row_batches: Option<Vec<mainframe_types::acp::extensions::ReplayBatchParams>>,
    pub row_frames: Option<bool>,
    pub batch_frames: Option<usize>,
    pub frames: Vec<mainframe_types::acp::extensions::BatchFrame>,
}

/// Stamp `rows` and pack them as the connection takes history: binary
/// frames, base64 batches, or plain.
pub fn pack(
    session_id: &str,
    mut rows: Vec<TurnRow>,
    row_stamp: &RowStamp,
    compressed: bool,
    binary: bool,
) -> PackedRows {
    stamp(&mut rows, row_stamp);
    if binary {
        let frames = row_frames(session_id, &rows);
        PackedRows {
            row_frames: Some(true),
            batch_frames: Some(frames.len()),
            frames,
            ..PackedRows::default()
        }
    } else if compressed {
        PackedRows {
            row_batches: Some(row_batches(session_id, &rows)),
            ..PackedRows::default()
        }
    } else {
        PackedRows {
            rows: Some(rows),
            ..PackedRows::default()
        }
    }
}

/// `_mainframe.dev/turn_rows` for `rows`, plain or as compressed batches.
pub fn turn_rows_notification(
    session_id: &str,
    rows: Vec<TurnRow>,
    replace: bool,
    compressed: bool,
) -> JsonRpcNotification {
    let (rows, batches) = if compressed {
        (None, Some(row_batches(session_id, &rows)))
    } else {
        (Some(rows), None)
    };
    notification(
        TURN_ROWS_METHOD,
        serde_json::json!(TurnRowsParams {
            session_id: session_id.to_string(),
            replace,
            rows,
            batches,
        }),
    )
}

/// `_mainframe.dev/turn_update`: `turn_id`'s new state.
pub fn turn_update_notification(
    session_id: &str,
    turn_id: &str,
    state: TurnRowState,
) -> JsonRpcNotification {
    notification(
        TURN_UPDATE_METHOD,
        serde_json::json!(TurnUpdateParams {
            session_id: session_id.to_string(),
            turn_id: turn_id.to_string(),
            state,
        }),
    )
}

fn notification(method: &str, params: Value) -> JsonRpcNotification {
    JsonRpcNotification {
        jsonrpc: "2.0".into(),
        method: method.into(),
        params: Some(params),
    }
}

#[cfg(test)]
#[path = "turn_rows_tests.rs"]
mod tests;
