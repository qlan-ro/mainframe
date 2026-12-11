//! A turn's own facts: how long it took, what it cost and how it ended.

use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use super::super::test_support::*;
use crate::encoder::{EncodedItem, encode_containers};

#[test]
fn a_turns_first_item_alone_says_how_long_it_took_what_it_cost_and_how_it_ended() {
    let timing = json!({"startedAtMs": 1_000, "completedAtMs": 4_000});
    let ran = |state: &str, timing: &Value, extra: Value| {
        let mut source = source(&[0], "claude", "p1");
        source["presentation"]["state"] = json!(state);
        source["presentation"]["timing"] = timing.clone();
        let mut meta = sourced(&[source]);
        meta.as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        meta
    };
    let said = |content, meta| message("a1", "assistant", content, meta);
    let none = json!({});
    let one = || json!([text("Intro. Answer.")]);
    let error = message(
        "e1",
        "error",
        json!([{"type": "error", "message": "API error"}]),
        Value::Null,
    );
    let open = call("t1", "Bash", json!({}), None);
    for (case, replies, facts) in [
        (
            "its provider turn's",
            vec![said(
                one(),
                ran(
                    "completed",
                    &timing,
                    json!({"cost_usd": 0.25, "turnDurationMs": 500}),
                ),
            )],
            " facts={costUsd:0.25,durationMs:3000,end:finished}",
        ),
        (
            "failed",
            vec![said(one(), ran("failed", &Value::Null, none.clone()))],
            " facts={end:error}",
        ),
        (
            "cancelled",
            vec![said(one(), ran("cancelled", &Value::Null, none.clone()))],
            " facts={end:stopped}",
        ),
        (
            "still running",
            vec![said(one(), ran("running", &Value::Null, none.clone()))],
            "",
        ),
        (
            "an error after it",
            vec![said(one(), Value::Null), error],
            " facts={end:error}",
        ),
        (
            "a step outside its provider turn with no outcome yet",
            vec![said(
                json!([text("x"), open]),
                ran("completed", &Value::Null, none.clone()),
            )],
            "",
        ),
        (
            "no provider timing: its stream times",
            vec![
                said(one(), json!({"turnDurationMs": 1_200})),
                message("a2", "assistant", one(), json!({"turnDurationMs": 300})),
            ],
            " facts={durationMs:1500}",
        ),
        (
            "a record that covers part of its block says nothing",
            vec![said(
                json!([text("Intro. "), text("Answer.")]),
                ran("completed", &timing, json!({"turnDurationMs": 500})),
            )],
            " facts={durationMs:500}",
        ),
    ] {
        let got = lines(&[vec![user("u1")], replies].concat());
        assert_eq!(
            got[0],
            format!("message:0:top:u1 turn:u1/0 prompt{facts}"),
            "{case}"
        );
        assert!(
            got[1..].iter().all(|line| !line.contains("facts")),
            "{case}: {got:?}"
        );
    }
}

/// A window at its byte limit keeps the turns it kept before stamps carried
/// facts and event calls were markers: both are measured as they were.
#[test]
fn a_window_at_its_limit_measures_neither_the_facts_nor_the_new_roles() {
    use crate::turn_window::{TurnIndex, Wire};
    let skill = call(
        "s1",
        "Skill",
        json!({"skill": "review"}),
        Some(("ok", false)),
    );
    let told = json!({"turnDurationMs": 500, "cost_usd": 0.5});
    let messages: Vec<DisplayMessage> = vec![
        user("u1"),
        message(
            "a1",
            "assistant",
            json!([text("Intro."), skill, text("Done.")]),
            told,
        ),
        user("u2"),
        reply("a2", json!([bash("t1", "make", true)])),
    ];
    let containers = encode_containers(&messages, None);
    let mut bare = containers.clone();
    for item in bare.iter_mut().flatten() {
        let turn = super::super::stamp_of(item).unwrap();
        let place =
            mainframe_types::acp::extensions::TurnItemMeta::new(turn.id, turn.part, turn.role);
        super::super::stamp(item, place);
    }
    let bytes = |items: &Vec<EncodedItem>| serde_json::to_string(items).unwrap().len();
    assert_ne!(
        bytes(&bare.concat()),
        bytes(&containers.concat()),
        "the stamps carry facts"
    );
    let wire = Wire::new(false, true, messages.len());
    // `work` was written where the intro (`answer`) and the call (`marker`) now take 2 bytes more.
    let before: usize = bare
        .iter()
        .enumerate()
        .map(|(at, items)| wire.bytes(at, items))
        .sum::<usize>()
        - 4;
    let fit = |limit| TurnIndex::new(&messages).fit(0, &mut containers.clone(), &wire, limit);
    assert_eq!(fit(before), 0, "both turns fit");
    assert_eq!(fit(before - 1), 2, "one byte less drops the older turn");
}
