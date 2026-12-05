//! Turn-grouped rows (#467): the turn an item belongs to, and the rows the
//! facade sends a client that opts into `turnRows`.
use serde::{Deserialize, Serialize};

use super::TurnCompletion;

/// [`super::ItemMeta::turn`]: where an item sits in its turn, and the facts
/// the daemon reads of it there. Facts are computed over the whole turn, so
/// they are the same live, replayed and from history, whatever window a
/// client holds; a client only formats them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnItemMeta {
    /// The turn's id, `turn:` + the id of its first container. A sub-agent's
    /// own item keeps its turn's `id`; every other field (`part` included) is read
    /// over its card's own items by the same rules (its first item per round
    /// carries `facts`).
    pub id: String,
    /// The part of the turn, from 0 at its prompt. A provider turn that
    /// starts by itself (a background task's reply) opens the next one (#526).
    pub part: u32,
    /// The role once the turn has ended: in a part, its last run of prose is
    /// the answer.
    pub role: TurnRole,
    /// Only where the role differs while the turn runs (its row's
    /// [`TurnRowState`] phase is running, or it needs the user): the prose
    /// of the last part that a later step left behind is work then, since a
    /// running part's answer is the prose after its last step. A client draws
    /// this role while the row runs and [`Self::role`] once it has ended.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub live_role: Option<TurnRole>,
    /// On a step of the turn's own that failed: whether a later step making
    /// the same call succeeded (`retried`) or not (`failed`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub outcome: Option<StepOutcome>,
    /// On a call that starts work which can outlive it: a sub-agent, a
    /// delegated task or a workflow run.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub child: Option<TurnChildKind>,
    /// On the items of a container another element shows: a skill's loaded
    /// text (its `Skill` call) or a delegated task's result (the task's card,
    /// in this turn or an earlier one). The calls that show it, in order.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub absorbed_by: Option<Vec<String>>,
    /// On the turn's first item only: what the whole turn says of itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub facts: Option<TurnFacts>,
    /// On a sub-agent's own item: which of the agent's rounds it belongs to,
    /// from 0 at its first. A round begins each time the agent is given input
    /// (a resumed Claude agent's prompt, a Codex card's next provider turn),
    /// so a card reopened inside one parent turn keeps its rounds apart while
    /// `id` still groups them into that turn's row. The card's steps and the
    /// agent's own transcript (`subagent_history_page`) number them alike.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub round: Option<u32>,
    /// Work that outlived the turn which started it and has ended: a delegated
    /// task's delivered result, a background agent's or command's notification,
    /// a Codex sub-agent's completion. On the items that carry the end (the
    /// container that delivered it, or the launching call itself when the end
    /// arrives on it), naming the launching calls, wherever they sit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completes: Option<Vec<TurnCompletion>>,
}

impl TurnItemMeta {
    /// A stamp with no facts.
    pub fn new(id: String, part: u32, role: TurnRole) -> Self {
        Self {
            id,
            part,
            role,
            live_role: None,
            outcome: None,
            child: None,
            absorbed_by: None,
            facts: None,
            round: None,
            completes: None,
        }
    }
}

/// How a failed step of a turn stands at the turn's end.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StepOutcome {
    /// No later step of the same tool and arguments succeeded.
    Failed,
    /// A later step of the same tool and arguments succeeded.
    Retried,
}

/// What kind of work a child call starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnChildKind {
    /// A sub-agent (Claude's `Task`/`Agent`, a Codex collab agent).
    Agent,
    /// A task delegated to another chat.
    Task,
    /// A workflow run.
    Workflow,
}

/// What a whole turn says of itself, from its own items: the same however
/// much of it a client holds. Rides the turn's first item
/// ([`TurnItemMeta::facts`]) and the row ([`TurnRow::facts`]).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnFacts {
    /// How long the provider worked on it: the sum of its provider turns'
    /// timings when each has one, else of the stream times its messages
    /// report.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    /// What the provider charged for it, summed over its messages.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost_usd: Option<f64>,
    /// How its own items say its last provider turn ended. Absent while a
    /// step has no outcome or nothing says. Distinct from
    /// [`TurnRowState::end`], which is the end the daemon saw a run reach.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end: Option<TurnEnd>,
}

impl TurnFacts {
    pub fn is_empty(&self) -> bool {
        self.duration_ms.is_none() && self.cost_usd.is_none() && self.end.is_none()
    }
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
    /// The whole turn's facts, as its first item carries them
    /// ([`TurnItemMeta::facts`]); also on a row whose first item was not
    /// sent (`itemsBefore`). Absent on a `continued` piece and when the
    /// turn says nothing of itself.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub facts: Option<TurnFacts>,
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
