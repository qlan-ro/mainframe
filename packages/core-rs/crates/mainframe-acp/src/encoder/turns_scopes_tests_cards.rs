//! The stamps of a sub-agent's card against the other places its steps show:
//! the Agent tab, a resumed round's card, a window opened on a step and a row.

use mainframe_types::acp::extensions::{HistoryAroundParams, TurnOrigin};
use serde_json::{Value, json};

use super::super::test_support::*;
use super::tests::{looking, transcript};
use crate::encoder::encode_containers;
use crate::history_page::{PageOptions, subagent_page};
use crate::session_state::SessionState;
use crate::turn_rows::{group, turn_of};

/// One record of an agent's transcript: whether it is a prompt, when the
/// adapter says, and its blocks.
type Record = (Option<bool>, Value);

/// A source of the three-second provider turn of `record`.
fn timed(path: &[usize], record: &str) -> Value {
    let mut source = source(path, "claude", record);
    source["presentation"]["timing"] = json!({"startedAtMs": 1_000, "completedAtMs": 4_000});
    source
}

/// The stamps of the Agent tab's page: the agent's own transcript, `records`,
/// from its last `containers`.
fn own_page(records: &[Record], containers: Option<i64>) -> Vec<Value> {
    let mut own = vec![user("look")];
    own.extend(records.iter().enumerate().map(|(at, (prompt, calls))| {
        let id = format!("r{at}");
        let sources: Vec<Value> = (0..calls.as_array().unwrap().len())
            .map(|part| timed(&[part], &id))
            .collect();
        let kind = if *prompt == Some(true) {
            "user"
        } else {
            "assistant"
        };
        message(&id, kind, calls.clone(), sourced(&sources))
    }));
    let params =
        serde_json::from_value(json!({"sessionId": "c", "agentId": "p", "containers": containers}));
    let page = subagent_page(&own, params.unwrap(), PageOptions::default());
    let updates = page.updates.expect("updates");
    updates
        .iter()
        .filter_map(|update| serde_json::to_value(turn_of(update)?).ok())
        .collect()
}

/// The card `card` holding `records`, as the parent's transcript shows it.
fn card(card: &str, records: &[Record]) -> (Value, Vec<Value>) {
    let mut calls = Vec::new();
    let mut sources = Vec::new();
    for (at, (prompt, parts)) in records.iter().enumerate() {
        for part in parts.as_array().unwrap() {
            let mut source = timed(&[0, calls.len()], &format!("r{at}"));
            source["sourceMessageId"] = json!(format!("{card}{at}"));
            source["userRecord"] = json!(prompt);
            source["presentation"]["parentToolUseId"] = json!(card);
            sources.push(source);
            calls.push(part.clone());
        }
    }
    (agent(card, json!(calls)), sources)
}

/// The card's steps and the Agent tab read one transcript, so they agree on
/// everything but where the turn sits.
#[test]
fn a_cards_steps_carry_the_stamps_of_the_agents_own_transcript() {
    let read = |records: &[Record]| -> (Vec<Value>, Vec<Value>) {
        let (card, sources) = card("p", records);
        let content = message("a1", "assistant", json!([card]), sourced(&sources));
        let inline = stamps(&[user("u1"), content]).split_off(2);
        let inline = inline
            .iter()
            .map(|(_, stamp)| serde_json::to_value(stamp).unwrap());
        (inline.collect(), own_page(records, None))
    };
    let resumed = [
        (Some(false), json!([delegate("d1", "T1"), text("Asked.")])),
        (Some(true), json!([task_result("T1", "completed")])),
        (Some(false), json!([text("Got it.")])),
        (Some(true), json!([text("Go on.")])),
        (
            Some(false),
            json!([bash("c1", "make", false), text("Done.")]),
        ),
    ];
    for (case, records) in [
        ("one round", &[(None, looking())][..]),
        ("resumed", &resumed),
    ] {
        let (mut inline, mut own) = read(records);
        own.remove(0);
        // A delivered result opens a turn there and a part of the round here.
        for stamp in inline.iter_mut().chain(&mut own) {
            for place in ["id", "part", "facts", "completes"] {
                stamp.as_object_mut().unwrap().remove(place);
            }
        }
        assert_eq!(inline, own, "{case}");
    }
    let (inline, own) = read(&[(None, looking())]);
    let facts = json!({"durationMs": 3_000, "end": "finished"});
    assert_eq!((&inline[0]["facts"], &own[0]["facts"]), (&facts, &facts));
}

/// Claude routes each resumed round to a card of its own, whose facts say
/// which round it is; a page that starts there numbers it alike.
#[test]
fn a_resume_card_and_a_page_from_its_round_number_it_alike() {
    let records = [
        (Some(false), json!([text("First.")])),
        (Some(true), json!([text("Go on.")])),
        (
            Some(false),
            json!([bash("c1", "make", false), text("Second.")]),
        ),
    ];
    let shown = |id: &str, records: &[Record], round: Option<u32>| {
        let (card, sources) = card(id, records);
        let mut meta = sourced(&sources);
        meta["subagentFacts"] = json!({ id: {"status": "completed", "round": round} });
        message(&format!("a-{id}"), "assistant", json!([card]), meta)
    };
    let parent = [
        user("u1"),
        shown("p", &records[..1], None),
        shown("s", &records[1..], Some(1)),
    ];
    let rounds: Vec<_> = stamps(&parent)
        .iter()
        .map(|(_, stamp)| stamp.round)
        .collect();
    assert_eq!(
        rounds,
        [None, None, Some(0), None, Some(1), Some(1), Some(1)]
    );
    let paged = own_page(&records, Some(2));
    let rounds: Vec<_> = paged.iter().map(|stamp| &stamp["round"]).collect();
    assert_eq!(rounds, [1, 1, 1]);
}

/// A window `history_around` opens on a step keeps the cards it sits under,
/// the full encoding's stamps, and its turn's own origin and facts.
#[test]
fn a_window_opened_on_a_sub_agents_step_stamps_as_the_full_encoding() {
    let mut messages = transcript(looking(), json!({"cost_usd": 0.25}));
    messages.push(user("u2"));
    let full = stamps(&messages);
    for (target, kept) in [
        ("tool:c2", vec!["tool:p", "tool:c2", "tool:c3"]),
        (
            "tool:g1",
            vec!["tool:p", "tool:n", "tool:g1", "message:0:task:n"],
        ),
    ] {
        let params = HistoryAroundParams {
            session_id: "c".into(),
            item_id: target.into(),
            before: Some(0),
            after: Some(1),
            include_descendants: Some(true),
        };
        let options = PageOptions {
            turn_rows: true,
            ..PageOptions::default()
        };
        let window = crate::history_around::prepare(&messages, &params, options);
        assert_eq!(window.first_item_id.as_deref(), Some(target));
        let rows = window.rows.unwrap();
        let sent: Vec<_> = rows
            .iter()
            .flat_map(|row| &row.items)
            .map(|u| turn_of(u).unwrap())
            .collect();
        let whole: Vec<_> = kept
            .iter()
            .map(|id| full.iter().find(|(item, _)| item == id).unwrap().1.clone())
            .collect();
        assert_eq!(sent, whole, "{target}");
        let row = serde_json::to_value(&rows[0]).unwrap();
        assert_eq!(
            (&row["turnId"], &row["origin"], &row["facts"]),
            (
                &json!("turn:u1"),
                &json!("prompt"),
                &json!({"costUsd": 0.25})
            ),
            "{target}"
        );
    }
}

/// The agent's own prompt is no prompt of the turn its card sits in.
#[test]
fn a_sub_agents_prompt_leaves_a_leading_row_leading() {
    let (card, sources) = card(
        "p",
        &[
            (Some(false), json!([text("One.")])),
            (Some(true), json!([text("Go on.")])),
        ],
    );
    let messages = [message("a1", "assistant", json!([card]), sourced(&sources))];
    let items = encode_containers(&messages, None).concat();
    let (rows, _) = group(SessionState::new().diff(&items));
    let origins: Vec<TurnOrigin> = rows.iter().map(|row| row.origin).collect();
    assert_eq!(origins, [TurnOrigin::Leading]);
}
