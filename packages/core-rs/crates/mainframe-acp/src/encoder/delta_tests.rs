use super::*;
use crate::encoder::ItemRole;

fn container(id: &str) -> Vec<EncodedItem> {
    vec![EncodedItem::Message {
        id: id.into(),
        role: ItemRole::Agent,
        content: vec![],
        meta: None,
    }]
}

/// `len` containers, with the ones that changed by ordinal.
fn delta(full: bool, len: usize, changes: &[(usize, &str)]) -> EncodedDelta {
    let changes = changes.iter().map(|(at, id)| (*at, container(id)));
    EncodedDelta {
        full,
        changes: changes.collect(),
        len,
    }
}

/// The same laws as `mainframe-display::DisplayDelta::merge`.
#[test]
fn merging_keeps_the_latest_of_each_container() {
    let base = || EncodedDelta::full(vec![container("a"), container("b")]);
    let cases = [
        (
            "a later full delta wins outright",
            vec![delta(false, 3, &[(0, "old"), (2, "gone")]), base()],
            delta(true, 2, &[(0, "a"), (1, "b")]),
        ),
        (
            "a full base stays full",
            vec![base(), delta(false, 2, &[(1, "b2")])],
            delta(true, 2, &[(0, "a"), (1, "b2")]),
        ),
        (
            "the union drops what a shrink removed",
            vec![
                delta(false, 3, &[(0, "a"), (2, "c")]),
                delta(false, 2, &[(1, "b")]),
            ],
            delta(false, 2, &[(0, "a"), (1, "b")]),
        ),
        (
            "a regrown container keeps nothing from before the shrink",
            vec![
                delta(false, 3, &[(0, "a"), (1, "b"), (2, "c")]),
                delta(false, 1, &[]),
                delta(false, 3, &[(1, "b2")]),
            ],
            delta(false, 3, &[(0, "a"), (1, "b2")]),
        ),
    ];
    for (case, deltas, merged) in cases {
        let result = deltas.into_iter().reduce(EncodedDelta::merge);
        assert_eq!(result, Some(merged), "{case}");
    }
}
