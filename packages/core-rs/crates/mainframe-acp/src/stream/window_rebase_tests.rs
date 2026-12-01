//! A window seeded from a partial list (a first window read from adapter pages) counts its
//! ordinals from a later start than the whole transcript. Once the transcript is known, the
//! floor and every held container move together (`SessionStream::rebase_window`).
use crate::encoder::ItemRole;
use crate::{EncodedDelta, EncodedItem, SessionStream, ThrottledFrame};

fn item(id: &str, text: &str) -> EncodedItem {
    EncodedItem::Message {
        id: id.into(),
        role: ItemRole::Agent,
        content: vec![mainframe_types::acp::content::ContentBlock::Text {
            text: text.into(),
            meta: None,
        }],
        meta: None,
    }
}

/// The whole transcript: seven older containers, then the three the partial list ends with.
fn canonical() -> Vec<Vec<EncodedItem>> {
    let mut containers: Vec<_> = (0..7)
        .map(|n| vec![item(&format!("old{n}"), "older")])
        .collect();
    containers.extend(tail());
    containers
}

fn tail() -> Vec<Vec<EncodedItem>> {
    vec![
        vec![item("a", "first")],
        vec![item("b", "second"), item("b2", "second, more")],
        vec![item("c", "third")],
    ]
}

/// Seeded from a five-container partial list whose window (floor `a`) starts at ordinal 2;
/// the whole transcript holds `a` at 7.
fn partial_stream() -> SessionStream {
    let mut containers = vec![Vec::new(), Vec::new()];
    containers.extend(tail());
    let mut stream = SessionStream::new(0);
    stream.seed_containers(&containers);
    stream.seed_window("chat", &containers, true);
    stream
}

fn resyncs(frames: &[ThrottledFrame]) -> bool {
    frames.iter().any(
        |frame| matches!(frame, ThrottledFrame::Raw(raw) if raw.contains("_mainframe.dev/resync")),
    )
}

fn names(frames: &[ThrottledFrame], id: &str) -> bool {
    format!("{frames:?}").contains(&format!("\"{id}\""))
}

#[test]
fn a_full_delta_after_the_prefix_grew_does_not_resync() {
    let mut stream = partial_stream();
    let frames = stream.on_revision_delta(&EncodedDelta::full(canonical()), Vec::new, 0, None);
    assert!(!resyncs(&frames), "the content is the same: {frames:?}");
    assert!(frames.is_empty(), "nothing changed or entered the window");
    assert_eq!(stream.history_floor(), Some("a"));
    assert!(!stream.rebase_pending());

    let mut next = canonical();
    next[9] = vec![item("c", "third, revised")];
    let frames = stream.on_revision_delta(&EncodedDelta::full(next), Vec::new, 0, None);
    assert!(!resyncs(&frames));
    assert!(names(&frames, "c"), "the revised item goes out: {frames:?}");
    assert!(!names(&frames, "old0"), "nothing before the floor does");
}

#[test]
fn a_sparse_delta_rebases_from_the_whole_encoding_first() {
    let mut stream = partial_stream();
    let mut revised = canonical();
    revised[9] = vec![item("c", "third, revised")];
    let sparse = EncodedDelta {
        full: false,
        len: 10,
        changes: vec![(9, revised[9].clone())],
    };
    let frames = stream.on_revision_delta(&sparse, || revised.clone(), 0, None);
    assert!(!resyncs(&frames));
    assert!(names(&frames, "c"));
    assert_eq!(stream.history_floor(), Some("a"));

    // The index now counts the whole transcript, so a later full delta lines up.
    let frames = stream.on_revision_delta(&EncodedDelta::full(revised), Vec::new, 0, None);
    assert!(frames.is_empty(), "{frames:?}");
}

#[test]
fn a_revision_that_appends_a_container_rebases_and_creates_it() {
    let mut stream = partial_stream();
    let mut grown = canonical();
    grown.push(vec![item("d", "new")]);
    let appended = EncodedDelta {
        full: false,
        len: 11,
        changes: vec![(10, grown[10].clone())],
    };
    let frames = stream.on_revision_delta(&appended, || grown.clone(), 0, None);
    assert!(!resyncs(&frames));
    assert!(names(&frames, "d"));
}

#[test]
fn a_restamp_rebases_so_a_page_before_the_floor_lands_at_its_ordinals() {
    let mut stream = partial_stream();
    assert!(stream.restamp_held(&canonical(), 0).is_empty());
    assert!(!stream.rebase_pending());

    let page = canonical()[5..7].to_vec();
    stream.prepend_history(5, &page, 10, Default::default());
    assert_eq!(stream.history_floor(), Some("old5"));

    // Every held id kept its order: a full delta changes nothing and resends nothing.
    let frames = stream.on_revision_delta(&EncodedDelta::full(canonical()), Vec::new, 0, None);
    assert!(frames.is_empty(), "{frames:?}");
    assert_eq!(stream.history_floor(), Some("old5"));
}

#[test]
fn a_rebase_happens_once() {
    let mut stream = partial_stream();
    assert!(stream.rebase_window(&canonical(), |_| false, 0).is_ok());
    // A second, different list is not a partial list's whole transcript any more.
    assert!(stream.rebase_window(&tail(), |_| false, 0).is_ok());
    assert_eq!(stream.history_floor(), Some("a"));
}

#[test]
fn a_diverged_tail_resyncs_and_blocks_the_window() {
    let mut stream = partial_stream();
    let mut diverged = canonical();
    diverged[9] = vec![item("other", "a different ending")];
    let frames = stream.restamp_held(&diverged, 0);
    assert!(resyncs(&frames), "{frames:?}");
    assert_eq!(stream.history_floor(), None);
    let later = EncodedDelta::full(diverged);
    assert!(
        stream
            .on_revision_delta(&later, Vec::new, 0, None)
            .is_empty()
    );
}

#[test]
fn a_transcript_newer_than_the_held_tail_resyncs() {
    let mut stream = partial_stream();
    let mut newer = canonical();
    newer.push(vec![item("unseen", "the window never held this")]);
    let Err(frames) = stream.rebase_window(&newer, |_| false, 0) else {
        panic!("the window is missing an item");
    };
    assert!(resyncs(&frames));
}

#[test]
fn a_suffix_a_revision_still_to_apply_rewrites_maps() {
    let mut stream = partial_stream();
    let mut newer = canonical();
    newer.push(vec![item("d", "appended by a buffered revision")]);
    assert!(stream.rebase_window(&newer, |pos| pos == 10, 0).is_ok());
    assert_eq!(stream.history_floor(), Some("a"));
    assert!(!stream.rebase_pending());
}

#[test]
fn held_ids_split_across_shifts_resync() {
    let mut stream = partial_stream();
    let mut split = canonical();
    // `b2` moved to its own container: the held container no longer maps by one shift.
    split[8] = vec![item("b", "second")];
    split.insert(9, vec![item("b2", "second, more")]);
    assert!(stream.rebase_window(&split, |_| false, 0).is_err());
}

#[test]
fn a_stream_seeded_from_the_whole_transcript_is_never_rebased() {
    let mut stream = SessionStream::new(0);
    stream.seed_containers(&canonical());
    stream.seed_window("chat", &canonical(), false);
    assert!(!stream.rebase_pending());
    assert!(stream.rebase_window(&tail(), |_| false, 0).is_ok());
    assert_eq!(stream.history_floor(), Some("old0"));
}
