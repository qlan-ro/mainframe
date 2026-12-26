use serde::{Deserialize, Serialize};

use super::ReplayBatchParams;
use crate::acp::update::SessionUpdate;

pub const WINDOWED_HISTORY_OPT_IN_KEY: &str = "windowedHistory";

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryWindow {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub containers: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<i64>,
    /// Whole turns to send, newest first. When set it replaces `containers`
    /// and `items`; a request without it keeps the container/item behavior.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turns: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub floor_item_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_item_ids: Option<Vec<String>>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryState {
    pub has_more: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub floor_item_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_item_ids: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPageParams {
    pub session_id: String,
    pub before: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub containers: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub items: Option<i64>,
    /// Whole turns to page back, replacing `containers` and `items` when set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turns: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until_item_id: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryPageResult {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updates: Option<Vec<SessionUpdate>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batches: Option<Vec<ReplayBatchParams>>,
    /// How many binary frames carry this result's updates, for a connection
    /// that opted into binary history frames. Present instead of `updates` and
    /// `batches`; `0` means the page has no updates.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch_frames: Option<usize>,
    /// The frames behind `batch_frames`, in order; never part of the JSON.
    #[serde(skip)]
    pub frames: Vec<super::BatchFrame>,
    /// The page as turn rows, for a connection that opted into `turnRows`:
    /// present instead of `updates`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rows: Option<Vec<super::TurnRow>>,
    /// The page's rows compressed as on [`super::TurnRowsParams::batches`]:
    /// present instead of `batches`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row_batches: Option<Vec<ReplayBatchParams>>,
    /// Set when `batch_frames` carry rows (JSON arrays of turn rows) rather
    /// than updates.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row_frames: Option<bool>,
    #[serde(flatten)]
    pub history: HistoryState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stale: Option<bool>,
}

/// `_mainframe.dev/history_trim`: the client cut its loaded window back to the newest page and
/// asks the connection to raise its history floor to `floorItemId`, so `history_page` accepts a
/// `before` at the new floor. The reply is a [`HistoryPageResult`] with no updates: the state
/// (`hasMore`, `floorItemId`), or `stale: true` when the floor could not be raised.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryTrimParams {
    pub session_id: String,
    pub floor_item_id: String,
}

/// `_mainframe.dev/history_around`: a page of items centred on one item,
/// independent of the connection's history floor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryAroundParams {
    pub session_id: String,
    pub item_id: String,
    /// Items before the target; defaults to 20, clamps to 0..=200.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<i64>,
    /// Items after the target; defaults to 20, clamps to 0..=200.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<i64>,
    /// Also return the target's descendants (a sub-agent's steps, the
    /// transitive `parentToolCallId` chain), up to a cap, whatever `after` says.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub include_descendants: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryAroundResult {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updates: Option<Vec<SessionUpdate>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batches: Option<Vec<ReplayBatchParams>>,
    /// Binary frame count, as on [`HistoryPageResult::batch_frames`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch_frames: Option<usize>,
    /// The frames behind `batch_frames`; never part of the JSON.
    #[serde(skip)]
    pub frames: Vec<super::BatchFrame>,
    /// Rows, as on [`HistoryPageResult::rows`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rows: Option<Vec<super::TurnRow>>,
    /// Compressed rows, as on [`HistoryPageResult::row_batches`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row_batches: Option<Vec<ReplayBatchParams>>,
    /// As on [`HistoryPageResult::row_frames`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row_frames: Option<bool>,
    /// Whether the transcript holds items before `firstItemId`.
    pub has_before: bool,
    /// Whether the transcript holds items after `lastItemId`.
    pub has_after: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub first_item_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_item_id: Option<String>,
    /// The item the request resolved to (a container id resolves to its first
    /// item, a tool-use id to its tool-call item).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_item_id: Option<String>,
    /// Ancestors of the first items (such as a sub-agent's parent tool call)
    /// sent only so the page renders; they precede `firstItemId`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_item_ids: Option<Vec<String>>,
    /// Set when `includeDescendants` was asked and the cap cut the descendants short.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub has_more_descendants: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stale: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistorySearchParams {
    pub session_id: String,
    pub query: String,
}

/// Who wrote a matching message. What another chat's agent sent here is an
/// agent's, although it stands in the user's place.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HistoryMatchRole {
    User,
    Assistant,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryMatch {
    pub container_id: String,
    pub item_id: String,
    pub occurrence: usize,
    pub role: HistoryMatchRole,
    /// When the message was written; absent when its record has no time.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timestamp: Option<String>,
    /// The turn row holding the item, for a connection that opted into
    /// `turnRows`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turn_id: Option<String>,
    /// The words around the match, for one outside the messages the
    /// connection has loaded.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snippet: Option<String>,
    /// Where in `snippet` this match starts, in UTF-16 units: the words can
    /// hold several.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snippet_at: Option<usize>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistorySearchResult {
    pub total: usize,
    pub matches: Vec<HistoryMatch>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubagentHistoryPageParams {
    pub session_id: String,
    pub agent_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub containers: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until_item_id: Option<String>,
    /// Names a Claude workflow run: `agent_id` is then one of its agents,
    /// whose transcript sits under the run's own directory.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workflow_run_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubagentHistoryParams {
    pub session_id: String,
    pub agent_id: String,
    /// As on [`SubagentHistoryPageParams::workflow_run_id`].
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workflow_run_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SubagentHistorySearchParams {
    #[serde(flatten)]
    pub target: SubagentHistoryParams,
    pub query: String,
}
