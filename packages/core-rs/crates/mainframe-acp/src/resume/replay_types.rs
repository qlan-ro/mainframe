use std::collections::HashSet;

use mainframe_types::acp::jsonrpc::JsonRpcRequest;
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
    /// Items of the window's oldest turn that come before its first item
    /// (a windowed replay that starts inside a turn); 0 otherwise. Counted as
    /// a turn-rows client holds the turn (`turn_rows::edges`).
    pub items_before: usize,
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
            items_before: 0,
        }
    }
}
