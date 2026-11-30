//! Snapshot chunks stay within their budgets: a row too large for one is
//! split between items, its later pieces marked `continued`.

use super::*;

/// What a client holds after applying `pieces` in order: each `continued`
/// piece appended to the row before it.
pub(super) fn join_pieces(pieces: Vec<TurnRow>) -> Vec<TurnRow> {
    let mut rows: Vec<TurnRow> = Vec::new();
    for piece in pieces {
        match rows.last_mut() {
            Some(row) if piece.continued => {
                assert_eq!(row.turn_id, piece.turn_id);
                assert_eq!(piece.items_before, None);
                assert_eq!(row.items_after, None, "only the last piece has itemsAfter");
                row.items.extend(piece.items);
                row.items_after = piece.items_after;
            }
            _ => rows.push(piece),
        }
    }
    rows
}

/// The rows each notification carries, plain.
fn notified(notes: &[JsonRpcNotification]) -> Vec<Vec<TurnRow>> {
    notes
        .iter()
        .map(|note| serde_json::from_value(note.params.as_ref().unwrap()["rows"].clone()).unwrap())
        .collect()
}

fn one_turn(items: usize, text_bytes: usize) -> Vec<TurnRow> {
    let mut messages = vec![message("u1", "user", json!([super::text("go")]))];
    let big = "x".repeat(text_bytes);
    for index in 0..items {
        messages.push(message(
            &format!("a{index}"),
            "assistant",
            json!([super::text(&big)]),
        ));
    }
    let (mut rows, _) = group(frames(&encode_containers(&messages, None)));
    mark_edges(
        &mut rows,
        Edges {
            before: EdgeCut {
                items: 7,
                leading: false,
                facts: None,
            },
            after: 2,
        },
    );
    rows
}

#[test]
fn a_turn_over_the_item_budget_spans_messages_as_continued_pieces() {
    let rows = one_turn(600, 1);
    assert_eq!(rows.len(), 1);
    let notes = turn_rows_notifications("c", rows.clone(), false);
    let chunks = notified(&notes);
    assert_eq!(chunks.len(), 3);
    for (index, chunk) in chunks.iter().enumerate() {
        let items: usize = chunk.iter().map(|row| row.items.len()).sum();
        assert!(items <= 256, "message {index} holds {items} items");
        assert_eq!(chunk[0].continued, index > 0);
    }
    assert_eq!(chunks[0][0].items_before, Some(7));
    assert_eq!(chunks[2][0].items_after, Some(2));
    assert_eq!(join_pieces(chunks.into_iter().flatten().collect()), rows);
}

#[test]
fn a_turn_over_the_byte_budget_spans_messages_as_continued_pieces() {
    let rows = one_turn(10, 300_000);
    let notes = turn_rows_notifications("c", rows.clone(), false);
    let chunks = notified(&notes);
    assert!(chunks.len() >= 3, "{} messages", chunks.len());
    for chunk in &chunks {
        let bytes: usize = chunk
            .iter()
            .flat_map(|row| &row.items)
            .map(crate::turn_window::encoded_bytes)
            .sum();
        assert!(
            bytes <= ROW_CHUNK_MAX_BYTES,
            "a message holds {bytes} bytes of items"
        );
    }
    assert_eq!(join_pieces(chunks.into_iter().flatten().collect()), rows);
    // Compressed, each message is one batch of the same pieces.
    let compressed = turn_rows_notifications("c", rows, true);
    assert_eq!(compressed.len(), notes.len());
}

#[test]
fn an_item_over_the_byte_budget_travels_alone() {
    let rows = one_turn(3, ROW_CHUNK_MAX_BYTES + 10);
    let chunks = notified(&turn_rows_notifications("c", rows.clone(), false));
    // The prompt and the first item cannot share: the item alone is over.
    let sizes: Vec<usize> = chunks.iter().map(|chunk| chunk[0].items.len()).collect();
    assert_eq!(sizes, [1, 1, 1, 1]);
    assert_eq!(join_pieces(chunks.into_iter().flatten().collect()), rows);
}
