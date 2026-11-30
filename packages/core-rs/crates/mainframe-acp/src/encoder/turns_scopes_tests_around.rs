//! A window opened around a sub-agent's step (`history_around`) stamps the
//! steps it keeps as the full encoding does, and its row keeps the turn's
//! own origin and facts.

use mainframe_types::acp::extensions::{HistoryAroundParams, TurnItemMeta, TurnOrigin, TurnRow};
use mainframe_types::acp::update::SessionUpdate;
use mainframe_types::display::DisplayMessage;
use serde_json::json;

use super::tests::{full_calls, message, stamps, text, transcript};
use crate::encoder::encode_containers;
use crate::history_page::PageOptions;
use crate::turn_rows::{group, turn_of};

/// The scenario turn, its parent message reporting a cost, and a next turn.
fn messages() -> Vec<DisplayMessage> {
    let mut messages = transcript(full_calls());
    messages[1].metadata = Some(serde_json::from_value(json!({"cost_usd": 0.25})).unwrap());
    messages.push(message("u2", "user", json!([text("next")])));
    messages
}

fn id_of(update: &SessionUpdate) -> String {
    let value = serde_json::to_value(update).unwrap();
    value["messageId"]
        .as_str()
        .or_else(|| value["toolCallId"].as_str())
        .unwrap()
        .to_string()
}

/// The full encoding's rows, as a turn-rows client receives them.
fn full_rows(messages: &[DisplayMessage]) -> Vec<TurnRow> {
    let items: Vec<_> = encode_containers(messages, None)
        .into_iter()
        .flatten()
        .collect();
    group(crate::session_state::SessionState::new().diff(&items)).0
}

/// The window around `item`, with one item after it; the kept items' ids.
fn around(messages: &[DisplayMessage], item: &str) -> (Vec<TurnRow>, Option<String>) {
    let params = HistoryAroundParams {
        session_id: "c".into(),
        item_id: item.into(),
        before: Some(0),
        after: Some(1),
        include_descendants: Some(true),
    };
    let options = PageOptions {
        turn_rows: true,
        ..PageOptions::default()
    };
    let result = crate::history_around::prepare(messages, &params, options);
    (result.rows.unwrap(), result.first_item_id)
}

/// The window's every kept item carries the stamp the full encoding gives
/// it; its row is the turn's, from its prompt, with the turn's facts.
fn assert_window(item: &str, kept: &[&str]) {
    let messages = messages();
    let full = stamps(&encode_containers(&messages, None));
    let (rows, first) = around(&messages, item);
    assert_eq!(first.as_deref(), Some(item));
    let sent: Vec<(String, TurnItemMeta)> = rows
        .iter()
        .flat_map(|row| &row.items)
        .map(|update| (id_of(update), turn_of(update).unwrap()))
        .collect();
    let ids: Vec<&str> = sent.iter().map(|(id, _)| id.as_str()).collect();
    assert_eq!(ids, kept);
    for (id, turn) in &sent {
        let whole = &full.iter().find(|(full_id, _)| full_id == id).unwrap().1;
        assert_eq!(turn, whole, "{id}");
    }
    let whole = &full_rows(&messages)[0];
    assert_eq!(rows[0].turn_id, "turn:u1");
    assert_eq!(rows[0].origin, TurnOrigin::Prompt);
    assert!(
        whole
            .facts
            .as_ref()
            .is_some_and(|f| f.cost_usd == Some(0.25))
    );
    assert_eq!(rows[0].facts, whole.facts);
}

/// The window opens inside the agent: its card rides as context.
#[test]
fn a_window_opened_inside_a_sub_agent_stamps_its_steps_as_the_full_encoding() {
    assert_window("tool:c2", &["tool:p", "tool:c2", "tool:c3"]);
}

/// The window opens inside the nested agent: both cards ride as context.
#[test]
fn a_window_opened_inside_a_nested_agent_stamps_its_steps_as_the_full_encoding() {
    assert_window(
        "tool:g1",
        &["tool:p", "tool:n", "tool:g1", "message:0:task:n"],
    );
}
