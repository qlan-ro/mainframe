//! A sub-agent's rounds across providers, the cards its own items show, and
//! the facts its rounds carry.

use mainframe_types::acp::extensions::{StepOutcome, TurnEnd, TurnItemMeta, TurnRole};
use mainframe_types::transcript_presentation::PresentationState;
use serde_json::{Value, json};

use super::super::cards::{CardIndex, TaskCards};
use super::super::fold;
use super::super::turn_facts::{Contribution, Presented, Unit};
use super::tests::{bash, full_calls, message, own_stamps, stamps, text};
use super::tests_records::{child_stamps, presented, source};
use crate::encoder::encode_containers;

/// A Codex child's part: block `index` of the card, from the child thread's
/// provider turn `turn`. Codex renders no child prompt, so a round shows only
/// as a new turn of the child's thread.
pub(super) fn codex(index: usize, turn: &str) -> Value {
    json!({"path": [0, index], "sourceMessageId": format!("m{index}"), "sourceBlockIndex": 0,
        "presentation": {"version": 1, "provider": "codex", "turnId": turn,
            "state": "completed", "finalEligible": true, "parentToolUseId": "p"}})
}

/// Finding 1: a reopened Codex card (`sendInput`, `resumeAgent`) holds two
/// rounds with no prompt between them. Each keeps its own answer, and a
/// success in the second never marks the first's failure retried.
#[test]
fn a_codex_childs_rounds_are_its_own_provider_turns() {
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
    let read: Vec<(TurnRole, Option<StepOutcome>, bool)> = child
        .iter()
        .map(|turn| (turn.role, turn.outcome, turn.facts.is_some()))
        .collect();
    assert_eq!(
        read,
        [
            (TurnRole::Work, Some(StepOutcome::Failed), true),
            (TurnRole::Answer, None, false),
            (TurnRole::Work, None, true),
            (TurnRole::Answer, None, false),
        ],
        "{child:#?}"
    );
}

/// Claude's resumed round (a prompt record) and Codex's (a new provider
/// turn) stamp the agent's steps alike.
#[test]
fn claude_and_codex_rounds_stamp_alike() {
    let steps = |calls: Value, sources| -> Vec<TurnItemMeta> {
        child_stamps(&presented(calls, sources))
            .into_iter()
            .filter(|turn| turn.role != TurnRole::Prompt)
            .map(|turn| TurnItemMeta {
                facts: None,
                ..turn
            })
            .collect()
    };
    let none = Value::Null;
    let claude = steps(
        json!([
            bash("c1", "make", Some(("boom", true))),
            text("First answer."),
            text("Go on."),
            bash("c2", "make", Some(("ok", false))),
            text("Second answer."),
        ]),
        vec![
            source(0, Some(("r1", false)), "r1", none.clone()),
            source(1, Some(("r2", false)), "r2", none.clone()),
            source(2, Some(("r3", true)), "r3", none.clone()),
            source(3, Some(("r4", false)), "r4", none.clone()),
            source(4, Some(("r5", false)), "r5", none),
        ],
    );
    let codex = steps(
        json!([
            bash("c1", "make", Some(("boom", true))),
            text("First answer."),
            bash("c2", "make", Some(("ok", false))),
            text("Second answer."),
        ]),
        vec![
            codex(0, "t1"),
            codex(1, "t1"),
            codex(2, "t2"),
            codex(3, "t2"),
        ],
    );
    assert_eq!(claude, codex);
}

fn delegate(id: &str, task: &str) -> Value {
    json!({"type": "tool_call", "id": id, "name": "mcp__mainframe__delegate_task",
        "input": {"prompt": "go"}, "category": "default",
        "result": {"content": format!("{{\"taskId\":\"{task}\",\"childChatId\":\"k\"}}"),
            "isError": false}})
}

fn task_result(task: &str) -> String {
    format!(
        "<mainframe-task-result task=\"{task}\" chat=\"k\" status=\"completed\">done</mainframe-task-result>"
    )
}

/// Finding 2: a sub-agent that delegates a task links the result it is
/// given to its own card, as its own transcript (the Agent tab) does.
#[test]
fn a_sub_agents_task_result_links_to_its_own_card() {
    let none = Value::Null;
    let inline = child_stamps(&presented(
        json!([
            delegate("d1", "T1"),
            text(&task_result("T1")),
            text("Got it.")
        ]),
        vec![
            source(0, Some(("r1", false)), "r1", none.clone()),
            source(1, Some(("r2", true)), "r2", none.clone()),
            source(2, Some(("r3", false)), "r3", none),
        ],
    ));
    let own = own_stamps(&[
        message("p0", "user", json!([text("look")])),
        message("p1", "assistant", json!([delegate("d1", "T1")])),
        message("p2", "user", json!([text(&task_result("T1"))])),
        message("p3", "assistant", json!([text("Got it.")])),
    ]);
    let absorbed = Some(vec!["d1".to_string()]);
    assert_eq!(inline[1].absorbed_by, absorbed, "{inline:#?}");
    // The agent's own transcript opens a turn at the delivered result, as a chat's does; the card's steps keep it a
    // part of the agent's round. Both place it in the same round, which is how the steps are grouped.
    let read = |turn: &TurnItemMeta| TurnItemMeta {
        id: String::new(),
        facts: None,
        part: 0,
        completes: None,
        ..turn.clone()
    };
    let own: Vec<TurnItemMeta> = own[1..].iter().map(|(_, turn)| read(turn)).collect();
    assert_eq!(inline.iter().map(read).collect::<Vec<_>>(), own);
}

/// Finding 3: a card's steps and the agent's own transcript report the same
/// facts. Neither carries a cost or stream time of the agent's records (no
/// adapter records one), and both time the round from its provider turn.
#[test]
fn a_cards_steps_report_the_facts_of_the_agents_own_transcript() {
    let timing = json!({"startedAtMs": 1_000, "completedAtMs": 4_000});
    let calls = full_calls();
    let blocks = calls.as_array().unwrap().len();
    let inline = child_stamps(&presented(
        calls.clone(),
        (0..blocks)
            .map(|i| source(i, None, "t1", timing.clone()))
            .collect(),
    ));
    let mut own = vec![
        message("p0", "user", json!([text("look")])),
        message("p1", "assistant", calls),
    ];
    own[1].metadata = Some(
        serde_json::from_value(json!({"presentationSources": {"version": 1, "sources":
            (0..blocks).map(|i| {
                let mut part = source(i, None, "t1", timing.clone());
                part["path"] = json!([i]);
                part["presentation"].as_object_mut().unwrap().remove("parentToolUseId");
                part
            }).collect::<Vec<_>>()}}))
        .unwrap(),
    );
    let own = stamps(&encode_containers(&own, None));
    let facts = inline[0].facts.clone().expect("the round's facts");
    assert_eq!(
        (facts.duration_ms, facts.end),
        (Some(3_000), Some(TurnEnd::Finished))
    );
    assert_eq!(facts.cost_usd, None);
    assert_eq!(Some(facts), own[0].1.facts);
}

/// Finding 4: a child whose every record is a provider turn of its own folds
/// in time linear in its parts.
#[test]
fn a_turn_of_many_provider_turns_folds_in_linear_time() {
    let units: Vec<Unit> = (0..60_000)
        .map(|item| Unit {
            item,
            presentation: Some(Presented {
                provider: "claude".into(),
                turn_id: format!("record-{item}"),
                state: PresentationState::Completed,
                timing: None,
            }),
            tool: None,
        })
        .collect();
    let contributions = [Contribution {
        units,
        ..Contribution::default()
    }];
    let index = CardIndex::new();
    let started = std::time::Instant::now();
    let read = fold::read(&contributions, &TaskCards::Kept(&index), u64::MAX);
    let elapsed = started.elapsed();
    assert_eq!(read.facts.and_then(|f| f.end), Some(TurnEnd::Finished));
    assert!(elapsed.as_secs() < 3, "folding took {elapsed:?}");
}
