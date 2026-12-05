//! A re-stamp queued behind a page or resume keeps its place among the
//! revisions buffered around it.
use std::sync::Arc;

use mainframe_acp::encoder::ItemRole;
use mainframe_acp::{EncodedDelta, EncodedItem, SessionStream};
use serde_json::json;

use super::super::super::super::facade_conn::StreamOp;
use super::super::run_op;
use super::buffer_op;

/// The held item, stamped into turn `turn`.
fn stamped(turn: &str) -> Vec<Vec<EncodedItem>> {
    vec![vec![EncodedItem::Message {
        id: "reply".into(),
        role: ItemRole::Agent,
        content: vec![mainframe_types::acp::content::ContentBlock::Text {
            text: "text".into(),
            meta: None,
        }],
        meta: Some(json!({ "_mainframe.dev": { "turn": { "id": turn } } })),
    }]]
}

fn revision(turn: &str) -> StreamOp {
    StreamOp::Revision {
        delta: Arc::new(EncodedDelta {
            full: false,
            len: 1,
            changes: vec![(0, stamped(turn).remove(0))],
        }),
        full: Arc::new(Vec::new),
        cursor: None,
    }
}

#[test]
fn a_revision_behind_a_queued_restamp_applies_after_it() {
    let mut pending = Vec::new();
    buffer_op(&mut pending, revision("a"));
    buffer_op(&mut pending, StreamOp::Restamp(Arc::new(stamped("a"))));
    buffer_op(&mut pending, revision("b"));
    assert!(matches!(
        pending.as_slice(),
        [
            StreamOp::Revision { .. },
            StreamOp::Restamp(_),
            StreamOp::Revision { .. }
        ]
    ));

    let mut stream = SessionStream::new(0);
    stream.seed_containers(&stamped("seeded"));
    // Each op a throttle interval apart, so every one flushes on its own.
    let mut now = 0;
    for op in pending {
        now += 10_000;
        run_op(&mut stream, op, now, false);
    }
    // The newest stamp is the one held: a revision repeating it sends nothing.
    let repeat = EncodedDelta::full(stamped("b"));
    let frames = stream.on_revision_delta(&repeat, Vec::new, now + 10_000, None);
    assert!(frames.is_empty(), "the older re-stamp won: {frames:?}");
}

#[test]
fn revisions_with_no_restamp_between_still_merge() {
    let mut pending = Vec::new();
    buffer_op(&mut pending, StreamOp::Restamp(Arc::new(stamped("a"))));
    buffer_op(&mut pending, revision("a"));
    buffer_op(&mut pending, revision("b"));
    assert!(matches!(
        pending.as_slice(),
        [StreamOp::Restamp(_), StreamOp::Revision { .. }]
    ));
}
