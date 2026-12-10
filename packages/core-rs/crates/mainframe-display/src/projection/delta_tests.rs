use super::*;
use mainframe_types::display::DisplayMessageType;

fn msg(id: &str) -> DisplayMessage {
    DisplayMessage {
        id: id.to_string(),
        chat_id: "c".to_string(),
        r#type: DisplayMessageType::User,
        content: Vec::new(),
        timestamp: "t".to_string(),
        metadata: None,
    }
}

fn delta(full: bool, changes: Vec<(usize, &str)>, len: usize) -> DisplayDelta {
    DisplayDelta {
        full,
        changes: changes.into_iter().map(|(o, id)| (o, msg(id))).collect(),
        len,
        snapshot: DisplaySnapshot::new(Vec::new()),
        stats: ProjectionStats::default(),
    }
}

fn shape(delta: &DisplayDelta) -> (bool, usize, Vec<(usize, &str)>) {
    let ids = delta.changes.iter().map(|(o, m)| (*o, m.id.as_str()));
    (delta.full, delta.len, ids.collect())
}

#[test]
fn merge_folds_deltas_like_applying_them_in_order() {
    let cases = [
        (
            "a later full delta wins outright",
            vec![delta(false, vec![(0, "a")], 1), delta(true, vec![], 3)],
            (true, 3, vec![]),
        ),
        (
            "a full base stays full",
            vec![delta(true, vec![], 5), delta(false, vec![(0, "x")], 2)],
            (true, 2, vec![]),
        ),
        (
            "a shrink then regrow keeps the later content",
            vec![
                delta(false, vec![(0, "a"), (1, "b"), (2, "c")], 3),
                delta(false, vec![], 1),
                delta(false, vec![(1, "b2"), (2, "c2")], 3),
            ],
            (false, 3, vec![(0, "a"), (1, "b2"), (2, "c2")]),
        ),
        (
            "the union keeps later entries on conflicting ordinals",
            vec![
                delta(false, vec![(0, "a"), (1, "b")], 2),
                delta(false, vec![(1, "b2")], 2),
            ],
            (false, 2, vec![(0, "a"), (1, "b2")]),
        ),
        (
            "ordinals at or above the later len are dropped",
            vec![
                delta(false, vec![(0, "a"), (1, "b"), (2, "c")], 3),
                delta(false, vec![(0, "a2")], 1),
            ],
            (false, 1, vec![(0, "a2")]),
        ),
    ];
    for (name, deltas, expected) in cases {
        let merged = deltas.into_iter().reduce(DisplayDelta::merge).unwrap();
        assert_eq!(shape(&merged), expected, "{name}");
    }
}
