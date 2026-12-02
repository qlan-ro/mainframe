use mainframe_types::acp::extensions::{HistoryAroundParams, HistoryPageParams};
use mainframe_types::display::DisplayMessage;
use serde_json::json;

use super::{encode_range, find_item, state, tail_from};
use crate::history_around;
use crate::history_page::{PageOptions, prepare};
use crate::turn_window::TurnIndex;

#[test]
fn marker_can_page_back_by_items() {
    assert_marker_pages_back("boundary", Some("boundary"), false);
}

#[test]
fn marker_can_page_back_by_turns() {
    assert_marker_pages_back("boundary", Some("boundary"), true);
}

#[test]
fn marker_without_provider_id_can_page_back() {
    assert_marker_pages_back("request", None, true);
}

fn messages_with_marker(vendor_id: Option<&str>) -> Vec<DisplayMessage> {
    serde_json::from_value(json!([
        {"id":"u0","chatId":"chat","type":"user","timestamp":"now","content":[{"type":"text","text":"first"}]},
        {"id":"a0","chatId":"chat","type":"assistant","timestamp":"now","content":[{"type":"text","text":"reply"}]},
        {"id":"request","chatId":"chat","type":"system","timestamp":"now","content":[
            {"type":"compaction","compaction":{"origin":"idle","requestId":"request",
                "sessionGeneration":"generation","vendorId":vendor_id}}
        ]},
        {"id":"u1","chatId":"chat","type":"user","timestamp":"now","content":[{"type":"text","text":"second"}]},
        {"id":"a1","chatId":"chat","type":"assistant","timestamp":"now","content":[{"type":"text","text":"reply"}]}
    ]))
    .unwrap()
}

fn assert_marker_pages_back(item_id: &str, vendor_id: Option<&str>, by_turns: bool) {
    let messages = messages_with_marker(vendor_id);
    let start = TurnIndex::new(&messages).start_before(messages.len(), 1);
    assert_eq!(start, 2);
    let floor = state(start, &encode_range(&messages, None, start, messages.len()))
        .floor_item_id
        .unwrap();
    assert_eq!(floor, item_id);

    let page = prepare(
        &messages,
        &HistoryPageParams {
            session_id: "chat".into(),
            before: floor.clone(),
            containers: None,
            items: (!by_turns).then_some(10),
            turns: by_turns.then_some(1),
            until_item_id: None,
        },
        PageOptions::default(),
    );
    assert_ne!(page.result.stale, Some(true));
    assert_eq!(page.start, 0);
    assert_eq!(
        ids(&page.containers),
        ids(&encode_range(&messages, None, 0, start))
    );
    let around = history_around::prepare(
        &messages,
        &HistoryAroundParams {
            session_id: "chat".into(),
            item_id: floor.clone(),
            before: None,
            after: None,
            include_descendants: None,
        },
        PageOptions::default(),
    );
    assert_ne!(around.stale, Some(true));
    assert_eq!(find_item(&messages, &floor), Some(start));
    assert!(
        tail_from(&messages, &floor).unwrap()[..start]
            .iter()
            .all(Vec::is_empty)
    );
}

fn ids(containers: &[Vec<crate::EncodedItem>]) -> Vec<String> {
    containers
        .iter()
        .flatten()
        .map(|item| item.id().to_owned())
        .collect()
}
