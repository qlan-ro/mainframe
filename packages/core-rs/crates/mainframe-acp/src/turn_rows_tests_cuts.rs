//! The sub-agent cut on every row path, the turns a reconnect re-stamps,
//! window edges, and bounded snapshot messages (#467 review round).

use mainframe_types::acp::extensions::{HistoryAroundParams, HistoryPageParams};

use super::*;
use crate::encoder::delta::EncodedDelta;

fn item_ids(updates: &[SessionUpdate]) -> Vec<String> {
    updates
        .iter()
        .filter_map(|update| Some(item_frame(update)?.0.to_string()))
        .collect()
}

/// `transcript()` with the card grown to `steps` steps.
fn with_steps(steps: usize) -> Vec<DisplayMessage> {
    let mut messages = transcript();
    messages[4] = message("a2", "assistant", json!([card(steps), text("all done")]));
    messages
}

/// Finding 3: a live revision diffs against the cut a turn-rows client
/// holds, so it never re-creates a step the client was not sent.
#[test]
fn a_live_revision_keeps_the_card_cut_like_the_snapshot() {
    let mut seed = encode_containers(&with_steps(5), None);
    trim(&mut seed);
    let mut state = SessionState::new();
    state.set_subagent_preview(true);
    state.seed_containers(&seed);
    let grown = encode_containers(&with_steps(6), None);
    let delta = EncodedDelta {
        full: false,
        changes: vec![(4, grown[4].clone())],
        len: grown.len(),
    };
    let updates = state.apply(&delta, || unreachable!("seeded"));
    let created = item_ids(&updates);
    assert!(created.contains(&"tool:step-5".to_string()), "{created:?}");
    for omitted in ["tool:step-0", "tool:step-1", "tool:step-2"] {
        assert!(!created.contains(&omitted.to_string()), "{created:?}");
    }
}

/// Finding 3: a reconnect's changed items are cut the same way: a dropped
/// step's frame goes, and the card comes whole and marked.
#[test]
fn a_reconnects_changed_items_are_cut_and_the_card_is_marked() {
    let whole = encode_containers(&with_steps(6), None);
    let mut cut = whole.clone();
    let trimmed = trim(&mut cut);
    let steps: Vec<EncodedItem> = whole[4]
        .iter()
        .filter(|item| ["tool:step-1", "tool:step-5"].contains(&item.id()))
        .cloned()
        .collect();
    let mut updates = SessionState::new().diff(&steps);
    trim_changed(&mut updates, &whole, &cut, &trimmed, &HashSet::new());
    assert_eq!(item_ids(&updates), ["tool:task", "tool:step-5"]);
    let SessionUpdate::ToolCallUpdate(card) = &updates[0] else {
        panic!("the card is a tool call");
    };
    let meta = card.meta.clone().flatten().unwrap();
    assert_eq!(meta[MAINFRAME_META_NAMESPACE]["subagentEarlierSteps"], true);
}

/// Finding 1: a turn that ended without changing an item, then a new turn:
/// the reconnect re-stamps the old one too.
#[test]
fn a_reconnect_restamps_the_turn_a_newer_one_took_over_from() {
    let containers = encode_containers(&transcript(), None);
    let order = turn_order(&containers);
    assert_eq!(order, ["turn:lead", "turn:u1", "turn:u2"]);
    let changed: Vec<EncodedItem> = containers[3..].iter().flatten().cloned().collect();
    let updates = SessionState::new().diff(&changed);
    assert_eq!(restamped_turns(&updates, &order), ["turn:u1", "turn:u2"]);
    assert_eq!(restamped_turns(&[], &order), ["turn:u2"]);
}

/// Finding 8: a window that starts inside the leading span keeps the row a
/// leading row.
#[test]
fn a_cut_leading_row_stays_leading() {
    let messages = vec![
        message("lead", "assistant", json!([tool("t1"), tool("t2")])),
        message("lead2", "assistant", json!([tool("t3")])),
        message("u1", "user", json!([text("go")])),
    ];
    assert_eq!(
        edges(&messages, (1, "tool:t3"), None, true).before,
        EdgeCut {
            items: 2,
            leading: true,
            facts: None
        }
    );
    let params = HistoryPageParams {
        session_id: "c".into(),
        before: "message:0:top:u1".into(),
        containers: None,
        items: Some(1),
        turns: None,
        until_item_id: None,
    };
    let options = PageOptions {
        turn_rows: true,
        ..Default::default()
    };
    let rows = prepare(&messages, &params, options).result.rows.unwrap();
    assert_eq!(rows[0].items_before, Some(2));
    assert_eq!(rows[0].origin, TurnOrigin::Leading);
}

/// Finding 7: a jump to a step the card would not show keeps every step, so
/// the target and the edges it reports are present.
#[test]
fn a_jump_to_an_earlier_step_reports_items_that_are_present() {
    let messages = with_steps(6);
    let params = HistoryAroundParams {
        session_id: "c".into(),
        item_id: "tool:step-0".into(),
        before: Some(1),
        after: Some(2),
        include_descendants: None,
    };
    let options = PageOptions {
        turn_rows: true,
        ..Default::default()
    };
    let result = crate::history_around::prepare(&messages, &params, options);
    let rows = result.rows.unwrap();
    let sent: Vec<String> = rows.iter().flat_map(ids).collect();
    for id in [
        result.target_item_id.as_ref(),
        result.first_item_id.as_ref(),
        result.last_item_id.as_ref(),
    ] {
        assert!(sent.contains(id.unwrap()), "{id:?} not in {sent:?}");
    }
    assert_eq!(
        sent,
        ["tool:task", "tool:step-0", "tool:step-1", "tool:step-2"]
    );
    // Counted on the same, uncut ids: the prompt before; steps 3..5 and the
    // closing prose after.
    assert_eq!(rows[0].items_before, Some(1));
    assert_eq!(rows[0].items_after, Some(4));
}

/// Finding 7: a jump to a step the card shows cuts whole containers first,
/// so the window and its edges count the turn as the client holds it.
#[test]
fn a_jump_to_a_shown_step_counts_edges_on_the_cut_turn() {
    let messages = with_steps(6);
    let params = HistoryAroundParams {
        session_id: "c".into(),
        item_id: "tool:step-4".into(),
        before: Some(1),
        after: Some(1),
        include_descendants: None,
    };
    let options = PageOptions {
        turn_rows: true,
        ..Default::default()
    };
    let result = crate::history_around::prepare(&messages, &params, options);
    let rows = result.rows.unwrap();
    let sent: Vec<String> = rows.iter().flat_map(ids).collect();
    assert_eq!(
        sent,
        ["tool:task", "tool:step-3", "tool:step-4", "tool:step-5"]
    );
    assert_eq!(result.first_item_id.as_deref(), Some("tool:step-3"));
    assert_eq!(result.last_item_id.as_deref(), Some("tool:step-5"));
    // The cut turn: prompt, card, steps 3..5, closing prose.
    assert_eq!(rows[0].items_before, Some(1));
    assert_eq!(rows[0].items_after, Some(1));
}

/// Finding 11: a large snapshot goes as bounded messages; the first replaces
/// the client's rows, the rest append.
#[test]
fn a_large_snapshot_goes_as_bounded_messages() {
    let mut messages = Vec::new();
    for turn in 0..40 {
        messages.push(message(&format!("u{turn}"), "user", json!([text("go")])));
        let tools: Vec<_> = (0..10).map(|i| tool(&format!("t{turn}-{i}"))).collect();
        messages.push(message(&format!("a{turn}"), "assistant", json!(tools)));
    }
    let (rows, _) = group(frames(&encode_containers(&messages, None)));
    for compressed in [false, true] {
        let notes = turn_rows_notifications("c", rows.clone(), compressed);
        assert!(notes.len() > 1);
        let replaces: Vec<bool> = notes
            .iter()
            .map(|note| note.params.as_ref().unwrap()["replace"] == true)
            .collect();
        assert!(replaces[0] && replaces[1..].iter().all(|replace| !replace));
    }
    let empty = turn_rows_notifications("c", Vec::new(), false);
    assert_eq!(empty.len(), 1);
    assert_eq!(empty[0].params.as_ref().unwrap()["rows"], json!([]));
}

#[test]
fn a_row_carries_its_turns_facts_even_when_its_first_item_was_cut() {
    let mut messages = with_steps(1);
    messages[2]
        .metadata
        .get_or_insert_with(Default::default)
        .insert("cost_usd".into(), serde_json::json!(0.5));
    let mut containers = crate::encoder::encode_containers(&messages, None);
    let items: Vec<_> = containers.iter().flatten().cloned().collect();
    let (rows, _) = super::group(crate::SessionState::new().diff(&items));
    assert_eq!(rows[1].facts.as_ref().and_then(|f| f.cost_usd), Some(0.5));
    assert!(rows[0].facts.is_none());

    // A window that opens inside the turn: the row gets the facts from the cut.
    let cut_at = (2, containers[2][0].id().to_string());
    let edges = edges(&messages, (cut_at.0, &cut_at.1), None, true);
    containers.drain(..2);
    let items: Vec<_> = containers.iter().flatten().cloned().collect();
    let (mut rows, _) = super::group(crate::SessionState::new().diff(&items));
    assert!(rows[0].facts.is_none());
    mark_edges(&mut rows, edges);
    assert_eq!(rows[0].facts.as_ref().and_then(|f| f.cost_usd), Some(0.5));
}
