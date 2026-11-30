//! A sub-agent's rounds by number (`round`): told apart under one parent
//! turn, and numbered alike on the card's steps and the agent's own pages.

use serde_json::{Value, json};

use super::tests::{bash, message, text};
use super::tests_records::{child_stamps, presented, source};
use super::tests_rounds::codex;

/// Round 1 finding 1: two rounds of a Codex card reopened inside one parent
/// turn, with no prompt between them, keep the parent turn's `id` (their row)
/// and are told apart by `round`.
#[test]
fn a_codex_childs_rounds_are_numbered_under_the_parent_turn() {
    let calls = json!([
        bash("c1", "make", Some(("boom", true))),
        text("First answer."),
        bash("c2", "make", Some(("ok", false))),
        text("Second answer."),
    ]);
    let sources = vec![
        codex(0, "t1"),
        codex(1, "t1"),
        codex(2, "t2"),
        codex(3, "t2"),
    ];
    let child = child_stamps(&presented(calls, sources));
    let placed: Vec<(&str, u32, Option<u32>)> = child
        .iter()
        .map(|turn| (turn.id.as_str(), turn.part, turn.round))
        .collect();
    assert_eq!(
        placed,
        [
            ("turn:u1", 0, Some(0)),
            ("turn:u1", 0, Some(0)),
            ("turn:u1", 0, Some(1)),
            ("turn:u1", 0, Some(1)),
        ]
    );
}

/// Each item's round on a sub-agent history page, in item order (one per
/// item, the first update naming it).
fn paged_rounds(own: &[mainframe_types::display::DisplayMessage]) -> Vec<(String, Option<u64>)> {
    use crate::history_page::{PageOptions, subagent_page};
    let request = mainframe_types::acp::extensions::SubagentHistoryPageParams {
        session_id: "c".into(),
        agent_id: "p".into(),
        before: None,
        containers: None,
        until_item_id: None,
    };
    let page = subagent_page(own, request, PageOptions::default());
    let updates = serde_json::to_value(page.updates.expect("updates")).unwrap();
    let mut seen = std::collections::HashSet::new();
    updates
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|update| {
            let id = update
                .get("toolCallId")
                .or_else(|| update.get("messageId"))?
                .as_str()?
                .to_string();
            let turn = update["_meta"]["_mainframe.dev"].get("turn")?;
            seen.insert(id.clone())
                .then(|| (id, turn.get("round").and_then(Value::as_u64)))
        })
        .collect()
}

/// Round 1 finding 1: a resumed agent's card steps and its own transcript as
/// the Agent tab pages it number its rounds alike.
#[test]
fn a_cards_steps_and_the_agents_own_pages_number_rounds_alike() {
    let none = Value::Null;
    let inline = child_stamps(&presented(
        json!([
            text("First answer."),
            text("Go on."),
            bash("c1", "make", Some(("ok", false))),
            text("Second answer."),
        ]),
        vec![
            source(0, Some(("r1", false)), "t1", none.clone()),
            source(1, Some(("r2", true)), "t2", none.clone()),
            source(2, Some(("r3", false)), "t2", none.clone()),
            source(3, Some(("r4", false)), "t2", none),
        ],
    ));
    let own = [
        message("p0", "user", json!([text("look")])),
        message("p1", "assistant", json!([text("First answer.")])),
        message("p2", "user", json!([text("Go on.")])),
        message(
            "p3",
            "assistant",
            json!([
                bash("c1", "make", Some(("ok", false))),
                text("Second answer.")
            ]),
        ),
    ];
    let paged = paged_rounds(&own);
    assert_eq!(paged.len(), 5, "{paged:?}");
    assert_eq!(
        paged[0].1,
        Some(0),
        "the agent's first prompt opens round 0"
    );
    let paged: Vec<Option<u64>> = paged[1..].iter().map(|(_, round)| *round).collect();
    let inline: Vec<Option<u64>> = inline
        .iter()
        .map(|turn| turn.round.map(u64::from))
        .collect();
    assert_eq!(inline, [Some(0), Some(1), Some(1), Some(1)]);
    assert_eq!(paged, inline);
}
