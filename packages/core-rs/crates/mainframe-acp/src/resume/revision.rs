//! Revision-cursor resume support. Resolves a `session/resume` cursor against a chat's `RevisionLog`
//! when the connection opted in and the chat has one; otherwise falls straight
//! through to the item/start replay (`super::replay`) with no `cursor` meta at
//! all, so a connection that never negotiated the feature sees no
//! revision-cursor fields.

use mainframe_types::sync::LockExt as _;
use std::collections::HashSet;
use std::sync::Mutex;

use mainframe_types::acp::extensions::RevisionCursor as WireRevisionCursor;
use mainframe_types::acp::update::SessionUpdate;

use crate::encoder::EncodedItem;
use crate::revision_log::{ReplayPlan, RevisionLog};

use super::{ReplayCursor, ResolvedCursor, replay, resolve_cursor};

/// What a resolved resume produces: the replay updates, whether it fell back
/// to a full replay, and — only for an opted-in connection with a log — the
/// boundary cursor the reply's `cursor` meta carries.
pub(super) struct Resolved {
    pub updates: Vec<SessionUpdate>,
    pub full_replay: bool,
    /// Only what changed since the cursor was sent.
    pub incremental: bool,
    pub cursor: Option<WireRevisionCursor>,
}

/// Resolve one `session/resume` against `items` (the fresh snapshot),
/// `from` (the request's cursor), and `revision_log` — the
/// chat's log (already locked for the duration of this call, under which
/// the log is seeded if unseeded and `plan` runs) paired with the boundary
/// `hub.rs::begin_resume` captured BEFORE the snapshot was read, right after
/// this resume's `AwaitingSeed` claim was installed.
///
/// That captured boundary, not this call's own `log.boundary()`, is what the
/// reply's `cursor` carries. `plan` still runs against the live log — its
/// `log_item != snapshot item` rule already covers anything that changed
/// between the captured boundary and now — but the reply must never claim
/// the client holds a revision that landed after the snapshot this call is
/// replaying against. A revision recorded in that gap (between the captured
/// boundary and this lock) reaches the client only through the hub's
/// buffered catch-up, sent after this reply; claiming it in the reply's own
/// cursor would let a later resume skip it permanently if the catch-up never
/// arrived (a dropped socket, or a client that commits the reply cursor
/// before applying catch-up).
pub(super) fn resolve(
    items: &[EncodedItem],
    containers: &[Vec<EncodedItem>],
    from: &ReplayCursor,
    revision_log: Option<(&Mutex<RevisionLog>, WireRevisionCursor)>,
    previews: &HashSet<String>,
) -> Resolved {
    let Some((log, boundary)) = revision_log else {
        return Resolved::replayed(items, from, previews, None);
    };
    let mut log = log.lock_recover();
    log.seed_containers(containers);
    if let ReplayCursor::Revision(cursor) = from
        && let ReplayPlan::Incremental(updates) = log.plan(cursor, items)
    {
        return Resolved {
            updates,
            full_replay: false,
            incremental: true,
            cursor: Some(boundary),
        };
    }
    // A start or item cursor still gets the boundary, so the client can
    // establish its first durable cursor.
    Resolved::replayed(items, from, previews, Some(boundary))
}

impl Resolved {
    /// The start/item replay; a revision cursor falls back to a full one.
    fn replayed(
        items: &[EncodedItem],
        from: &ReplayCursor,
        previews: &HashSet<String>,
        cursor: Option<WireRevisionCursor>,
    ) -> Self {
        let resolved = resolve_cursor(items, from);
        let incremental = matches!(resolved, ResolvedCursor::Found(_));
        let (updates, full_replay) = replay(items, resolved, previews);
        Self {
            updates,
            full_replay,
            incremental,
            cursor,
        }
    }
}

#[cfg(test)]
#[path = "revision_tests.rs"]
mod tests;
