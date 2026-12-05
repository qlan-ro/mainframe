//! The production turn rows (`mainframe_acp::turn_rows`) for a display list:
//! the parity tests compare what a turn-rows client receives live and from
//! history.

use std::collections::HashMap;

use mainframe_acp::SessionState;
use mainframe_acp::encoder::{EncodedItem, encode_containers};
use mainframe_acp::turn_rows;
use mainframe_types::acp::extensions::TurnRow;
use mainframe_types::display::DisplayMessage;
use serde_json::Value;

/// The rows a full replay of `display` sends a turn-rows client.
fn build(display: &[DisplayMessage]) -> (Vec<TurnRow>, HashMap<String, EncodedItem>) {
    let mut containers = encode_containers(display, None);
    turn_rows::trim(&mut containers);
    let items: Vec<EncodedItem> = containers.into_iter().flatten().collect();
    let (rows, rest) = turn_rows::group(SessionState::new().diff(&items));
    assert!(rest.is_empty(), "a replay of items holds only item frames");
    let by_id = items
        .into_iter()
        .map(|item| (item.id().to_string(), item))
        .collect();
    (rows, by_id)
}

fn frame_id(frame: &Value) -> String {
    frame["messageId"]
        .as_str()
        .or(frame["toolCallId"].as_str())
        .expect("an item frame names its item")
        .to_string()
}

/// Each row as the encoded items its frames were created from.
pub fn turns(display: &[DisplayMessage]) -> Vec<Vec<EncodedItem>> {
    let (rows, by_id) = build(display);
    rows.into_iter()
        .map(|row| {
            row.items
                .iter()
                .map(|frame| {
                    let id = frame_id(&serde_json::to_value(frame).unwrap());
                    by_id[&id].clone()
                })
                .collect()
        })
        .collect()
}

/// The rows as JSON, each item frame's `_meta` passed through `normalize`.
pub fn values(display: &[DisplayMessage], normalize: impl Fn(&mut Value)) -> Vec<Value> {
    let (rows, _) = build(display);
    rows.into_iter()
        .map(|row| {
            let mut value = serde_json::to_value(row).unwrap();
            for frame in value["items"].as_array_mut().unwrap() {
                if let Some(meta) = frame.get_mut("_meta") {
                    normalize(meta);
                }
            }
            value
        })
        .collect()
}
