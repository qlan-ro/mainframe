//! Turn-grouped rows (#467): the turn an item belongs to, and the rows the
//! facade sends a client that opts into `turnRows`.
use serde::{Deserialize, Serialize};

/// [`super::ItemMeta::turn`]: where an item sits in its turn.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnItemMeta {
    /// The turn's id, `turn:` + the id of its first container.
    pub id: String,
    /// The part of the turn, from 0 at its prompt. A provider turn that
    /// starts by itself (a background task's reply) opens the next one (#526).
    pub part: u32,
    pub role: TurnRole,
}

/// What an item is to its turn.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnRole {
    /// The visible user prompt, and a steered one inside the turn.
    Prompt,
    /// Steps: tool calls, thinking, prose that is not an answer.
    Work,
    /// Markers that stay on the turn's spine (compaction, provider switch, skill loads).
    Marker,
    /// Prose that stays visible outside the turn's fold.
    Answer,
}

/// The `initialize` request `_meta["_mainframe.dev"]` key a client sets to
/// `true` to receive turn-grouped rows ([`TurnRowsParams`],
/// [`TurnUpdateParams`]). Absent or `false` keeps the item stream exactly as
/// it was. The daemon answers such an `initialize` with
/// [`super::MainframeCapabilities::turn_rows`] set; it never advertises it
/// otherwise.
pub const TURN_ROWS_OPT_IN_KEY: &str = "turnRows";

/// The notification carrying whole rows: a resume snapshot.
pub const TURN_ROWS_METHOD: &str = "_mainframe.dev/turn_rows";

/// The notification carrying one row's new state.
pub const TURN_UPDATE_METHOD: &str = "_mainframe.dev/turn_update";

/// One turn as the screen draws it: the span from a visible prompt to the
/// next, or the leading span before the first prompt. A row groups the same
/// items the item stream sends; it is not a second item grammar.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnRow {
    /// `turn:` + the id of the turn's first container: the id every item's
    /// [`TurnItemMeta::id`] carries, stable live, replayed and from history.
    pub turn_id: String,
    pub origin: TurnOrigin,
    /// The row's items in order, each exactly its complete create frame on
    /// the item stream. A sub-agent card carries its last 3 steps; a card
    /// that held more is marked `subagentEarlierSteps`.
    pub items: Vec<crate::acp::update::SessionUpdate>,
    /// Only on a window's oldest row, when the window starts inside the
    /// turn: how many of the turn's items come before the first one sent.
    /// [`Self::origin`] stays the turn's own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items_before: Option<usize>,
    /// Only on a history window's newest row (`history_page`,
    /// `history_around`), when the window ends inside the turn: how many of
    /// the turn's items follow the last one sent.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items_after: Option<usize>,
    /// This row continues the row just before it (the previous chunk's
    /// last, in a snapshot's messages or a page's batches): a row too large
    /// for one chunk is split between items. A client appends `items` to
    /// that row; `itemsBefore` rides only the first piece, `itemsAfter` only
    /// the last.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub continued: bool,
    pub state: TurnRowState,
}

/// Whether a row starts at a prompt or is the leading span before the first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnOrigin {
    Prompt,
    Leading,
}

/// A row's state, stamped by the facade hub as it sends the row.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnRowState {
    pub phase: TurnPhase,
    /// How the turn ended, when the daemon saw it end.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<TurnEnd>,
    /// A permission request, question or plan approval of this turn (or of a
    /// sub-agent it started) waits for the user.
    pub needs_you: bool,
}

impl TurnRowState {
    /// A turn that is over, with no end the daemon saw.
    pub fn ended() -> Self {
        Self {
            phase: TurnPhase::Ended,
            end: None,
            needs_you: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnPhase {
    Running,
    Ended,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnEnd {
    Finished,
    Stopped,
    Error,
}

/// `_mainframe.dev/turn_rows`'s params. A resume snapshot goes as bounded
/// messages (at most 256 items and about 1 MB of item JSON each): the first
/// `replace: true` starts the snapshot, each later one (`replace: false`)
/// appends its rows in order. A row that does not fit is split between
/// items; its later pieces are marked [`TurnRow::continued`] and append to
/// the row before them. The rows travel as `rows`, or, for a connection that
/// opted into compressed replay, as `batches`: each a zlib-deflated JSON
/// array of rows in base64, `count` rows each, in order. A client stages
/// the messages and commits the snapshot with its cursor on
/// `replay_complete`; a disconnect before then discards the partial
/// snapshot.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnRowsParams {
    pub session_id: String,
    pub replace: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rows: Option<Vec<TurnRow>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batches: Option<Vec<super::ReplayBatchParams>>,
}

/// `_mainframe.dev/turn_update`'s params: a row's new state. Rides the same
/// per-session FIFO as the items, so a turn's end never overtakes its last
/// chunk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnUpdateParams {
    pub session_id: String,
    pub turn_id: String,
    pub state: TurnRowState,
}
