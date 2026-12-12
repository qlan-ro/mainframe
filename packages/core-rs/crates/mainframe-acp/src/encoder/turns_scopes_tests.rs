//! A sub-agent's own items, stamped by its own transcript's rules.

use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use super::super::test_support::*;

/// A turn whose sub-agent `p` made `calls`; the parent answers after it.
pub(super) fn transcript(calls: Value, meta: Value) -> Vec<DisplayMessage> {
    let content = json!([agent("p", calls), text("All done.")]);
    vec![user("u1"), message("a1", "assistant", content, meta)]
}

/// The lines of `p`'s own items: no prompt, card or parent's answer.
fn steps(calls: Value, sources: &[Value]) -> Vec<String> {
    let mut lines = lines(&transcript(calls, sourced(sources)));
    lines.pop();
    lines.split_off(2)
}

/// A failed step retried, another failed for good, a nested agent, an answer.
pub(super) fn looking() -> Value {
    json!([
        text("Looking."),
        bash("c1", "make", true),
        bash("c2", "make", false),
        bash("c3", "lint", true),
        agent("n", json!([bash("g1", "ls", true), text("Nested answer.")])),
        text("Found it."),
    ])
}

/// `turns[i]` is the Codex provider turn of step `i`; `None` names none.
fn codex(turns: &[Option<&str>]) -> Vec<Value> {
    let named = turns.iter().enumerate();
    named
        .filter_map(|(at, turn)| Some(source(&[0, at], "codex", (*turn)?)))
        .collect()
}

/// The same for Claude, whose every record is a turn: `(record, is a prompt)`.
fn claude(records: &[(&str, bool)]) -> Vec<Value> {
    let parts = records.iter().enumerate();
    parts
        .map(|(at, (record, prompt))| {
            let mut source = source(&[0, at], "claude", record);
            source["sourceMessageId"] = json!(record);
            source["userRecord"] = json!(prompt);
            source
        })
        .collect()
}

#[test]
fn a_sub_agents_items_are_stamped_over_its_own_rounds() {
    let skill = call(
        "s1",
        "Skill",
        json!({"skill": "review"}),
        Some(("loaded", false)),
    );
    let loaded =
        json!({"type": "skill_loaded", "skillName": "review", "path": "p", "content": "c"});
    let twice = || {
        json!([
            bash("c1", "make", true),
            text("One."),
            bash("c2", "make", false),
            text("Two.")
        ])
    };
    let between = || {
        json!([
            bash("c1", "make", true),
            bash("c2", "ls", false),
            bash("c3", "make", false),
            text("Two.")
        ])
    };
    let (a, b) = (Some("A"), Some("B"));
    let cases: [(&str, Value, Vec<Value>, &[&str]); 6] = [
        (
            "each agent is a scope of its own",
            looking(),
            vec![],
            &[
                "message:0:task:p turn:u1/0 work round=0",
                "tool:c1 turn:u1/0 work outcome=retried round=0",
                "tool:c2 turn:u1/0 work round=0",
                "tool:c3 turn:u1/0 work outcome=failed round=0",
                "tool:n turn:u1/0 work child=agent round=0",
                "tool:g1 turn:u1/0 work outcome=failed round=0",
                "message:0:task:n turn:u1/0 answer round=0",
                "message:1:task:p turn:u1/0 answer round=0",
            ],
        ),
        (
            "its skill load is shown by its own call",
            json!([skill, loaded]),
            vec![],
            &[
                "tool:s1 turn:u1/0 marker round=0",
                "message:0:task:p turn:u1/0 marker absorbedBy=[s1] round=0",
            ],
        ),
        (
            "a Claude agent's next prompt opens a round, with its own retries and answer",
            json!([
                bash("c1", "make", true),
                text("One."),
                text("Go on."),
                bash("c2", "make", false),
                text("Two.")
            ]),
            claude(&[
                ("r1", false),
                ("r2", false),
                ("r3", true),
                ("r4", false),
                ("r5", false),
            ]),
            &[
                "tool:c1 turn:u1/0 work outcome=failed round=0",
                "message:0:top:r2 turn:u1/0 answer round=0",
                "message:0:top:r3 turn:u1/0 prompt round=1",
                "tool:c2 turn:u1/0 work round=1",
                "message:0:top:r5 turn:u1/0 answer round=1",
            ],
        ),
        (
            "a Codex agent shows no prompt: its next provider turn opens the round",
            twice(),
            codex(&[a, a, b, b]),
            &[
                "tool:c1 turn:u1/0 work facts={end:finished} outcome=failed round=0",
                "message:0:task:p turn:u1/0 answer round=0",
                "tool:c2 turn:u1/0 work facts={end:finished} round=1",
                "message:1:task:p turn:u1/0 answer round=1",
            ],
        ),
        (
            "a step that names no turn keeps the turns around it apart",
            between(),
            codex(&[a, None, b, b]),
            &[
                "tool:c1 turn:u1/0 work facts={end:finished} outcome=failed round=0",
                "tool:c2 turn:u1/0 work round=0",
                "tool:c3 turn:u1/0 work facts={end:finished} round=1",
                "message:0:task:p turn:u1/0 answer round=1",
            ],
        ),
        (
            "a turn's late step joins its own round",
            between(),
            codex(&[a, b, a, b]),
            &[
                "tool:c1 turn:u1/0 work facts={end:finished} outcome=retried round=0",
                "tool:c2 turn:u1/0 work facts={end:finished} round=1",
                "tool:c3 turn:u1/0 work round=0",
                "message:0:task:p turn:u1/0 answer round=1",
            ],
        ),
    ];
    for (case, calls, sources, expected) in cases {
        assert_eq!(steps(calls, &sources), expected, "{case}");
    }
}

/// 60,000 calls, each its own provider turn (a Claude agent's every record
/// is one) and each then claimed by a skill load, fold in linear time.
#[test]
fn a_long_round_folds_in_linear_time() {
    use super::super::turn_facts::{Contribution, Kind, Presented, Status, Tool, Unit};
    const CALLS: usize = 60_000;
    let units = (0..CALLS).map(|item| Unit {
        item,
        presentation: Some(Presented {
            provider: "claude".into(),
            turn_id: format!("record-{item}"),
            state: mainframe_types::transcript_presentation::PresentationState::Completed,
            timing: None,
        }),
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
    });
    let mut contributions = vec![Contribution {
        units: units.collect(),
        ..Contribution::default()
    }];
    contributions.resize_with(CALLS + 1, || Contribution {
        kind: Kind::System {
            skill: Some("review".into()),
        },
        ..Contribution::default()
    });
    let started = std::time::Instant::now();
    let mut read = super::fold::read(
        &contributions,
        &super::TaskCards::Kept(&Default::default()),
        u64::MAX,
    );
    let elapsed = started.elapsed();
    assert_eq!(
        read.take(CALLS, 0).absorbed_by,
        Some(vec!["s0".to_string()]),
        "the last load, the oldest call"
    );
    assert!(read.facts.is_some_and(|facts| facts.end.is_some()));
    assert!(elapsed.as_secs() < 3, "folding took {elapsed:?}");
}
