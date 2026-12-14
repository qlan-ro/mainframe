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
//! - each row has a state ([`stamp()`]): running or ended, how it ended, and
//!   whether it needs the user. The facade hub supplies the values (it knows
//!   the run state and the open gates); this module stays pure.
//!
//! The cut applies on every row path: a snapshot ([`trim`],
//! [`trim_updates`]), a reconnect's changed items ([`trim_changed`]), the
//! live stream (`SessionStream::set_subagent_preview`) and history pages.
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
pub use batches::{PackedRows, ROW_CHUNK_MAX_BYTES, pack, row_batches, row_frames};
#[path = "turn_rows_window.rs"]
mod window;
pub use window::{EdgeCut, Edges, edges, mark_edges};
#[path = "turn_rows_stamp.rs"]
mod stamp;
pub use stamp::{RowStamp, stamp};
#[path = "turn_rows_changed.rs"]
mod changed;
pub use changed::{restamped_turns, trim_changed, turn_order};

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
        SessionUpdate::CompactionUpdate(compaction) => Some((
            compaction.compaction_id.as_str(),
            compaction.meta.as_ref().and_then(Option::as_ref),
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

fn is_child(update: &SessionUpdate) -> bool {
    item_frame(update)
        .and_then(|(_, meta)| meta?.get(MAINFRAME_META_NAMESPACE))
        .is_some_and(|ns| ns.get("parentToolCallId").is_some())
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
                continued: false,
                state: TurnRowState::ended(),
                facts: turn.as_ref().and_then(|turn| turn.facts.clone()),
            });
            prompted.push(false);
        }
        if let (Some(turn), Some(flag)) = (&turn, prompted.last_mut()) {
            // A sub-agent's own prompt (a resumed round) is no prompt of the turn.
            *flag |= turn.role == TurnRole::Prompt && turn.part == 0 && !is_child(&update);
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

impl Trimmed {
    /// Nothing was cut: the containers are as they came.
    pub fn is_empty(&self) -> bool {
        self.dropped.is_empty()
    }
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
    updates.retain(|update| item_frame(update).is_none_or(|(id, _)| !trimmed.dropped.contains(id)));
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

/// A snapshot's `_mainframe.dev/turn_rows` notifications: rows cut into
/// bounded messages as [`batches`] cuts them (a row too large for one
/// message continues in the next, its piece marked `continued`), plain or
/// as one compressed batch each. The first replaces the client's rows, the
/// rest append in order; an empty snapshot is one empty replace.
pub fn turn_rows_notifications(
    session_id: &str,
    rows: Vec<TurnRow>,
    compressed: bool,
) -> Vec<JsonRpcNotification> {
    let mut chunks = batches::chunks(rows);
    if chunks.is_empty() {
        chunks.push(Vec::new());
    }
    chunks
        .into_iter()
        .enumerate()
        .map(|(index, chunk)| {
            let (rows, batches) = if compressed {
                let batch = batches::chunk_batch(session_id, &chunk);
                (None, Some(batch.into_iter().collect()))
            } else {
                (Some(chunk), None)
            };
            notification(
                TURN_ROWS_METHOD,
                serde_json::json!(TurnRowsParams {
                    session_id: session_id.to_string(),
                    replace: index == 0,
                    rows,
                    batches,
                }),
            )
        })
        .collect()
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
