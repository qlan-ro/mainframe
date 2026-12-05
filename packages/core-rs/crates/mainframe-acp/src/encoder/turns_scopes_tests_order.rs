//! A sub-agent's rounds when its provider turns arrive out of step: an item
//! with no turn between two turns, a turn's item after another turn's, and
//! many skill loads, live, from history and in full.

use mainframe_types::acp::extensions::{StepOutcome, TurnItemMeta, TurnRole};
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use super::super::cards::{CardIndex, TaskCards};
use super::super::fold;
use super::super::turn_facts::{Contribution, Kind, Status, Tool, Unit};
use super::tests::{bash, message, stamps, text};
use super::tests_records::{child_stamps, presented};
use super::tests_rounds::codex;
use crate::encoder::encode_containers;
use crate::encoder::turns::LiveTurns;
use crate::history_window::encode_range;

/// The agent's steps `calls`, each presented from the provider turn its
/// entry in `turns` names (`None`: no turn, as a late item's live).
fn turn_of(calls: &Value, turns: &[Option<&str>], count: usize) -> Vec<DisplayMessage> {
    let calls = Value::Array(calls.as_array().unwrap()[..count].to_vec());
    let sources = turns[..count]
        .iter()
        .enumerate()
        .filter_map(|(index, turn)| turn.map(|turn| codex(index, turn)))
        .collect();
    let mut messages = presented(calls, sources);
    messages.push(message("u2", "user", json!([text("next")])));
    messages
}

/// The agent's stamps, after asserting that streaming its steps one by one
/// and a history page holding the turn both stamp as the full encoding.
fn stamped(calls: Value, turns: &[Option<&str>]) -> Vec<TurnItemMeta> {
    let steps: Vec<Vec<DisplayMessage>> = (1..=turns.len())
        .map(|count| turn_of(&calls, turns, count))
        .collect();
    let mut client = encode_containers(&steps[0], None);
    let mut live = LiveTurns::seeded(&steps[0], &client);
    for pair in steps.windows(2) {
        let changed = (0..pair[1].len()).filter(|&i| pair[0].get(i) != Some(&pair[1][i]));
        for (ordinal, items) in live.apply(&pair[1], changed, None) {
            client[ordinal] = items;
        }
        assert_eq!(client, encode_containers(&pair[1], None), "live");
    }
    let full = steps.last().unwrap();
    let page = encode_range(full, None, 1, 2);
    assert_eq!(
        stamps(&page),
        stamps(&encode_containers(full, None)[1..2]),
        "history"
    );
    let mut turn = full.clone();
    turn.pop();
    child_stamps(&turn)
}

fn read(stamps: &[TurnItemMeta]) -> Vec<(TurnRole, Option<StepOutcome>, bool)> {
    stamps
        .iter()
        .map(|turn| (turn.role, turn.outcome, turn.facts.is_some()))
        .collect()
}

/// Round 2 finding 1: a step with no provider turn between two turns' steps
/// of one record leaves them two rounds. The second turn's success never
/// marks the first's failure retried, and each round says its facts.
#[test]
fn a_step_with_no_turn_keeps_the_turns_around_it_apart() {
    let calls = json!([
        bash("c1", "make", Some(("boom", true))),
        bash("c2", "ls", Some(("ok", false))),
        bash("c3", "make", Some(("ok", false))),
        text("Second answer."),
    ]);
    let child = stamped(calls, &[Some("A"), None, Some("B"), Some("B")]);
    assert_eq!(
        read(&child),
        [
            (TurnRole::Work, Some(StepOutcome::Failed), true),
            (TurnRole::Work, None, false),
            (TurnRole::Work, None, true),
            (TurnRole::Answer, None, false),
        ],
        "{child:#?}"
    );
}

/// Round 2 finding 2: a turn's step after another turn's joins its own
/// round. The turn is stamped once, and its retry reads both its steps.
#[test]
fn a_turns_late_step_joins_its_own_round() {
    let calls = json!([
        bash("c1", "make", Some(("boom", true))),
        bash("c2", "ls", Some(("ok", false))),
        bash("c3", "make", Some(("ok", false))),
        text("Second answer."),
    ]);
    let child = stamped(calls, &[Some("A"), Some("B"), Some("A"), Some("B")]);
    assert_eq!(
        read(&child),
        [
            (TurnRole::Work, Some(StepOutcome::Retried), true),
            (TurnRole::Work, None, true),
            (TurnRole::Work, None, false),
            (TurnRole::Answer, None, false),
        ],
        "{child:#?}"
    );
}

/// Round 2 finding 4: many loads of one skill, each after all its calls,
/// claim them in time linear in the calls.
#[test]
fn many_skill_loads_claim_their_calls_in_linear_time() {
    const CALLS: usize = 60_000;
    let units = (0..CALLS)
        .map(|item| Unit {
            item,
            presentation: None,
            tool: Some(Tool {
                call_id: format!("s{item}"),
                marker: true,
                status: Status::Success,
                skill: Some("review".into()),
                child: None,
                launched_only: false,
                retry_key: item as u64,
                task: None,
            }),
        })
        .collect();
    let mut contributions = vec![Contribution {
        units,
        ..Contribution::default()
    }];
    contributions.extend((0..CALLS).map(|_| Contribution {
        kind: Kind::System {
            skill: Some("review".into()),
        },
        ..Contribution::default()
    }));
    let index = CardIndex::new();
    let started = std::time::Instant::now();
    let mut read = fold::read(&contributions, &TaskCards::Kept(&index), u64::MAX);
    let elapsed = started.elapsed();
    // The first load claims the newest call, the last the oldest.
    let mut claimed = |container| read.take(container, 0).absorbed_by;
    assert_eq!(claimed(1), Some(vec![format!("s{}", CALLS - 1)]));
    assert_eq!(claimed(CALLS), Some(vec!["s0".to_string()]));
    assert!(elapsed.as_secs() < 3, "folding took {elapsed:?}");
}
