use super::*;
use std::io::Read;

use base64::Engine as _;
use mainframe_types::acp::extensions::{
    HistoryPageParams, MAINFRAME_META_NAMESPACE, TurnEnd, TurnPhase,
};
use mainframe_types::display::DisplayMessage;
use serde_json::json;

use crate::encoder::encode_containers;
use crate::history_page::{PageOptions, prepare};
use crate::session_state::SessionState;

fn message(id: &str, kind: &str, content: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": "t", "content": content,
    }))
    .unwrap()
}

fn text(text: &str) -> Value {
    json!({"type": "text", "text": text})
}

fn tool(id: &str) -> Value {
    json!({"type": "tool_call", "id": id, "name": "Bash", "input": {}, "category": "default",
        "result": {"content": "ok", "isError": false}})
}

fn card(steps: usize) -> Value {
    let calls: Vec<_> = (0..steps).map(|i| tool(&format!("step-{i}"))).collect();
    json!({"type":"task_group","agentId":"task","taskArgs":{},"calls":calls})
}

/// A leading container, then two prompted turns; the second holds a
/// sub-agent card with five steps.
fn transcript() -> Vec<DisplayMessage> {
    vec![
        message("lead", "assistant", json!([text("hello")])),
        message("u1", "user", json!([text("one")])),
        message(
            "a1",
            "assistant",
            json!([text("looking"), tool("t1"), text("done")]),
        ),
        message("u2", "user", json!([text("two")])),
        message("a2", "assistant", json!([card(5), text("all done")])),
    ]
}

/// The create frames a fresh replay sends for `containers`.
fn frames(containers: &[Vec<EncodedItem>]) -> Vec<SessionUpdate> {
    let items: Vec<_> = containers.iter().flatten().cloned().collect();
    SessionState::new().diff(&items)
}

fn ids(row: &TurnRow) -> Vec<String> {
    row.items
        .iter()
        .map(|update| item_frame(update).unwrap().0.to_string())
        .collect()
}

#[test]
fn rows_group_the_replay_frames_by_turn_and_keep_every_frame_in_order() {
    let containers = encode_containers(&transcript(), None);
    let updates = frames(&containers);
    let mut with_state = updates.clone();
    with_state.push(SessionUpdate::UsageUpdate(
        mainframe_types::acp::update::UsageUpdate {
            used: 1,
            size: 2,
            cost: None,
            meta: None,
        },
    ));
    let (rows, rest) = group(with_state);
    let turns: Vec<_> = rows.iter().map(|row| row.turn_id.as_str()).collect();
    assert_eq!(turns, ["turn:lead", "turn:u1", "turn:u2"]);
    let origins: Vec<_> = rows.iter().map(|row| row.origin).collect();
    assert_eq!(
        origins,
        [TurnOrigin::Leading, TurnOrigin::Prompt, TurnOrigin::Prompt]
    );
    assert_eq!(rest.len(), 1);
    let regrouped: Vec<SessionUpdate> = rows.into_iter().flat_map(|row| row.items).collect();
    assert_eq!(regrouped, updates);
}

#[test]
fn trimmed_frames_keep_a_cards_last_steps_and_mark_it() {
    let mut containers = encode_containers(&transcript(), None);
    let mut updates = frames(&containers);
    let trimmed = trim(&mut containers);
    trim_updates(&mut updates, &trimmed);
    // The frames now describe exactly the trimmed containers.
    assert_eq!(updates, frames(&containers));
    let (rows, _) = group(updates);
    assert_eq!(
        ids(&rows[2]),
        [
            "message:0:top:u2",
            "tool:task",
            "tool:step-2",
            "tool:step-3",
            "tool:step-4",
            "message:0:top:a2"
        ]
    );
    let SessionUpdate::ToolCallUpdate(card) = &rows[2].items[1] else {
        panic!("the card is a tool call");
    };
    let meta = card.meta.clone().flatten().unwrap();
    assert_eq!(meta[MAINFRAME_META_NAMESPACE]["subagentEarlierSteps"], true);
}

#[test]
fn the_stamp_puts_the_hub_state_on_the_last_turn_only() {
    let (mut rows, _) = group(frames(&encode_containers(&transcript(), None)));
    let running = TurnRowState {
        phase: TurnPhase::Running,
        end: None,
        needs_you: true,
    };
    stamp(
        &mut rows,
        &RowStamp {
            last_turn: Some("turn:u2".into()),
            state: running.clone(),
            ends: vec![("turn:u1".into(), TurnEnd::Stopped)],
        },
    );
    assert_eq!(rows[2].state, running);
    // An earlier turn keeps the end the hub saw.
    assert_eq!(rows[1].state.end, Some(TurnEnd::Stopped));
    assert_eq!(rows[0].state, TurnRowState::ended());
    let wire = serde_json::to_value(&rows[2]).unwrap();
    assert_eq!(wire["state"], json!({"phase": "running", "needsYou": true}));
    let finished = TurnRowState {
        phase: TurnPhase::Ended,
        end: Some(TurnEnd::Finished),
        needs_you: false,
    };
    stamp(
        &mut rows,
        &RowStamp {
            last_turn: Some("turn:u2".into()),
            state: finished.clone(),
            ends: Vec::new(),
        },
    );
    assert_eq!(rows[2].state, finished);
}

fn inflate(data: &[u8]) -> Vec<TurnRow> {
    let mut json = String::new();
    flate2::read::ZlibDecoder::new(data)
        .read_to_string(&mut json)
        .unwrap();
    serde_json::from_str(&json).unwrap()
}

#[test]
fn compressed_rows_decode_to_the_same_rows_once_pieces_are_joined() {
    let mut messages = Vec::new();
    for turn in 0..40 {
        messages.push(message(&format!("u{turn}"), "user", json!([text("go")])));
        let tools: Vec<_> = (0..10).map(|i| tool(&format!("t{turn}-{i}"))).collect();
        messages.push(message(&format!("a{turn}"), "assistant", json!(tools)));
    }
    let (rows, _) = group(frames(&encode_containers(&messages, None)));
    let batches = row_batches("c", rows.clone());
    assert!(batches.len() > 1);
    let mut decoded = Vec::new();
    for batch in &batches {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(&batch.data)
            .unwrap();
        let chunk = inflate(&bytes);
        assert_eq!(chunk.len(), batch.count);
        decoded.extend(chunk);
    }
    assert_eq!(join_pieces(decoded), rows);
    let frames = row_frames("c", rows.clone());
    let from_frames: Vec<TurnRow> = frames.iter().flat_map(|f| inflate(&f.bytes)).collect();
    assert_eq!(join_pieces(from_frames), rows);
}

#[test]
fn a_page_starting_inside_a_turn_says_how_many_of_its_items_came_before() {
    let mut messages = vec![message("u1", "user", json!([text("go")]))];
    for index in 0..6 {
        messages.push(message(
            &format!("a{index}"),
            "assistant",
            json!([tool(&format!("t{index}"))]),
        ));
    }
    let params = HistoryPageParams {
        session_id: "c".into(),
        before: "tool:t5".into(),
        containers: None,
        items: Some(2),
        turns: None,
        until_item_id: None,
    };
    let page = prepare(
        &messages,
        &params,
        PageOptions {
            turn_rows: true,
            ..Default::default()
        },
    );
    let rows = page.result.rows.unwrap();
    assert!(page.result.updates.is_none());
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].turn_id, "turn:u1");
    assert_eq!(ids(&rows[0]), ["tool:t3", "tool:t4"]);
    // The prompt and t0..t2 are earlier in the turn, t5 later: the page
    // ends where the client's window begins.
    assert_eq!(rows[0].items_before, Some(4));
    assert_eq!(rows[0].items_after, Some(1));
    assert_eq!(rows[0].origin, TurnOrigin::Prompt);
    let item_page = prepare(&messages, &params, PageOptions::default());
    assert!(item_page.result.rows.is_none());
    assert_eq!(
        item_page.result.updates.unwrap(),
        rows.into_iter()
            .flat_map(|row| row.items)
            .collect::<Vec<_>>()
    );
}

#[test]
fn notifications_name_their_methods_and_pack_rows_plainly_or_compressed() {
    let (rows, _) = group(frames(&encode_containers(&transcript(), None)));
    let plain = turn_rows_notifications("c", rows.clone(), false);
    assert_eq!(plain.len(), 1);
    assert_eq!(plain[0].method, "_mainframe.dev/turn_rows");
    let params = plain[0].params.clone().unwrap();
    assert_eq!(params["replace"], true);
    assert_eq!(params["rows"].as_array().unwrap().len(), 3);
    let compressed = turn_rows_notifications("c", rows, true)[0]
        .params
        .clone()
        .unwrap();
    assert!(compressed.get("rows").is_none());
    assert_eq!(compressed["batches"][0]["count"], 3);
    let update = turn_update_notification("c", "turn:u2", TurnRowState::ended());
    assert_eq!(update.method, "_mainframe.dev/turn_update");
    assert_eq!(
        update.params.unwrap(),
        json!({"sessionId": "c", "turnId": "turn:u2",
            "state": {"phase": "ended", "needsYou": false}})
    );
}

#[test]
fn a_window_counts_the_turn_before_its_first_item() {
    let messages = vec![
        message("u1", "user", json!([text("go")])),
        message("a1", "assistant", json!([tool("t1"), tool("t2")])),
        message("a2", "assistant", json!([tool("t3")])),
        message("u2", "user", json!([text("next")])),
    ];
    let before = |at: usize, id: &str| edges(&messages, (at, id), None, true).before;
    assert_eq!(before(0, "message:0:top:u1"), EdgeCut::default());
    // The prompt and a1's two calls come before a2.
    assert_eq!(
        before(2, "tool:t3"),
        EdgeCut {
            items: 3,
            leading: false,
            facts: None
        }
    );
    // u2 opens its turn.
    assert_eq!(before(3, "message:0:top:u2"), EdgeCut::default());
    // Inside a container: the prompt and t1 come before t2.
    assert_eq!(before(1, "tool:t2").items, 2);
}

#[path = "turn_rows_tests_chunks.rs"]
mod chunks;
#[path = "turn_rows_tests_cuts.rs"]
mod cuts;
use chunks::join_pieces;
