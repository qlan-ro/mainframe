use std::collections::HashSet;

use mainframe_types::acp::jsonrpc::{JsonRpcRequest, JsonRpcResponse};
use mainframe_types::acp::update::SessionUpdate;
use mainframe_types::adapter::ControlRequest;

use super::SeedCopy;
use crate::encoder::EncodedItem;

/// Everything besides the JSON-RPC response a `session/resume` call
/// produces: the replay `session/update` notifications, and — when a gate
/// was open — the `session/request_permission` request redelivering it.
pub struct ResumeReplay {
    pub updates: Vec<SessionUpdate>,
    pub pending_permission_request: Option<JsonRpcRequest>,
    /// The raw `ControlRequest` behind `pending_permission_request` — the
    /// caller registers it against the redelivered request's id so the
    /// client's answer can be parsed (`gates::parse_answer`) later.
    pub pending_gate: Option<ControlRequest>,
    /// The full encoded item sequence the snapshot produced (not just the
    /// post-cursor `updates`) — the caller seeds its live diff state with
    /// this so streaming after a resume deltas against what the client now
    /// holds.
    pub items: Vec<EncodedItem>,
    /// `items`, grouped back into its per-container shape — the same list
    /// `encoder::encode_containers` produced. `items` stays the flat form
    /// `plan`/`itemCount` use; a container-aware caller (a seeded
    /// `SessionStream`/`RevisionLog`) seeds from this instead of re-flattening.
    pub containers: Vec<Vec<EncodedItem>>,
    /// The tool-call ids this replay sent as result previews — empty unless the
    /// connection opted in. The caller seeds its live diff state with the same
    /// set so later revisions of those items stay trimmed on this connection.
    pub preview_ids: HashSet<String>,
    /// The reply's own transcript, when the log was left unseeded (`seed_copy.rs`).
    pub seed_copy: Option<SeedCopy>,
    /// `updates` hold only what changed since the client's cursor (an item
    /// cursor it still holds, or a revision-cursor plan), not the transcript.
    pub incremental: bool,
    /// Where the window's oldest turn starts above its first item (a windowed
    /// replay that starts inside a turn); empty otherwise, and when no one
    /// reads rows from it. Counted against the first id a turn-rows client is
    /// sent (`turn_rows::edges`).
    pub oldest_cut: crate::turn_rows::EdgeCut,
    /// What the reply's `itemCount` counts.
    pub item_count: ItemCount,
    /// The replay was encoded from a partial list (a first window read from
    /// adapter pages), so its container ordinals count from a later start
    /// than the whole transcript's: the seeded stream is rebased once the
    /// history loads (`SessionStream::rebase_window`).
    pub partial_list: bool,
}

/// What a resume reply's `_meta["_mainframe.dev"].itemCount` counts, so a
/// caller that reshapes the replay (turn rows cut sub-agent cards) can say
/// the same of what it sends.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum ItemCount {
    /// The item frames the replay sends.
    #[default]
    Sent,
    /// Every item of the snapshot.
    Snapshot,
}

/// Set a resume reply's `itemCount`; a reply without one is left alone.
pub fn set_item_count(response: &mut JsonRpcResponse, count: usize) {
    use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
    use mainframe_types::acp::jsonrpc::JsonRpcOutcome;
    if let JsonRpcOutcome::Result { result } = &mut response.outcome
        && let Some(slot) = result
            .get_mut("_meta")
            .and_then(|meta| meta.get_mut(MAINFRAME_META_NAMESPACE))
            .and_then(|ns| ns.get_mut("itemCount"))
    {
        *slot = serde_json::json!(count);
    }
}

impl ResumeReplay {
    /// The replay of a request that never reached a session.
    pub(crate) fn empty() -> Self {
        Self {
            updates: Vec::new(),
            pending_permission_request: None,
            pending_gate: None,
            items: Vec::new(),
            containers: Vec::new(),
            preview_ids: HashSet::new(),
            seed_copy: None,
            incremental: false,
            oldest_cut: Default::default(),
            item_count: ItemCount::Sent,
            partial_list: false,
        }
    }
}
