//! The resume buffer's one rule: revisions merge, everything else queues.

use std::sync::Arc;

use super::super::super::facade_conn::StreamOp;

/// Buffer `op` in arrival order — except a revision, which MERGES into the
/// newest revision already waiting (`EncodedDelta::merge`) rather than
/// replacing or queueing behind it, so a container an earlier buffered delta
/// touched but a later one did not stays in the merged result. The later
/// op's `full` fallback and cursor win outright: `full` is never
/// forced from a buffered op regardless (the drain always hits an already-
/// seeded stream), and the cursor is the later, higher one —
/// `RevisionLog`'s monotonic revision counter guarantees that ordering.
///
/// A queued re-stamp is a merge boundary: a revision that arrives behind it
/// queues behind it too. Merged ahead of it, the newer revision's turn stamps
/// would land first and the older re-stamp would overwrite them.
pub(super) fn buffer_op(pending: &mut Vec<StreamOp>, op: StreamOp) {
    let StreamOp::Revision {
        delta,
        full,
        cursor,
    } = op
    else {
        pending.push(op);
        return;
    };
    let newest = pending
        .iter()
        .rposition(|held| matches!(held, StreamOp::Revision { .. } | StreamOp::Restamp(_)));
    let Some(index) = newest.filter(|&index| matches!(pending[index], StreamOp::Revision { .. }))
    else {
        pending.push(StreamOp::Revision {
            delta,
            full,
            cursor,
        });
        return;
    };
    let StreamOp::Revision { delta: base, .. } = &pending[index] else {
        unreachable!("just matched above")
    };
    let merged = Arc::new((**base).clone().merge((*delta).clone()));
    pending[index] = StreamOp::Revision {
        delta: merged,
        full,
        cursor,
    };
}

#[cfg(test)]
#[path = "fanout_buffer_tests.rs"]
mod tests;
