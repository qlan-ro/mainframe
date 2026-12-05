//! A sub-agent's records: resumed rounds and its turns' facts.

use mainframe_types::acp::extensions::{TurnEnd, TurnItemMeta, TurnOrigin, TurnRole};
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use super::tests::{agent, bash, stamps, text, transcript};
use crate::encoder::encode_containers;

/// A child's presentation source: block `index` of the card at top-level
/// block 0, from the agent's provider turn `turn`; `record` names the
/// agent's own record it came from (a resumed agent's), `Some(true)` for a
/// prompt.
pub(super) fn source(
    index: usize,
    record: Option<(&str, bool)>,
    turn: &str,
    timing: Value,
) -> Value {
    let mut source = json!({"path": [0, index], "sourceMessageId": record.map_or("s", |r| r.0),
        "sourceBlockIndex": 0,
        "presentation": {"version": 1, "provider": "claude", "turnId": turn,
            "state": "completed", "finalEligible": true, "parentToolUseId": "p",
            "timing": timing}});
    if let Some((_, user)) = record {
        source["userRecord"] = json!(user);
    }
    source
}

/// The turn with the agent's `calls` presented by `sources`.
pub(super) fn presented(calls: Value, sources: Vec<Value>) -> Vec<DisplayMessage> {
    let mut messages = transcript(json!([]));
    messages[1] = serde_json::from_value(json!({
        "id": "a1", "chatId": "c", "type": "assistant", "timestamp": "t",
        "content": [agent("p", calls), text("All done.")],
        "metadata": {"presentationSources": {"version": 1, "sources": sources}},
    }))
    .unwrap();
    messages
}

/// The agent's own items' stamps: all but the prompt, the card and the
/// parent's answer.
pub(super) fn child_stamps(messages: &[DisplayMessage]) -> Vec<TurnItemMeta> {
    let all = stamps(&encode_containers(messages, None));
    all[2..all.len() - 1]
        .iter()
        .map(|(_, turn)| turn.clone())
        .collect()
}

#[test]
fn a_resumed_round_is_a_turn_of_its_own_with_its_own_answer() {
    let calls = json!([
        text("First answer."),
        text("Go on."),
        bash("c1", "make", Some(("ok", false))),
        text("Second answer."),
    ]);
    let none = Value::Null;
    let child = child_stamps(&presented(
        calls,
        vec![
            source(0, Some(("r1", false)), "t1", none.clone()),
            source(1, Some(("r2", true)), "t2", none.clone()),
            source(2, Some(("r3", false)), "t2", none.clone()),
            source(3, Some(("r4", false)), "t2", none),
        ],
    ));
    let roles: Vec<TurnRole> = child.iter().map(|turn| turn.role).collect();
    // Each round's last prose is its answer; the step after the resume
    // prompt leaves the first round's answer as it was.
    assert_eq!(
        roles,
        [
            TurnRole::Answer,
            TurnRole::Prompt,
            TurnRole::Work,
            TurnRole::Answer
        ],
        "{child:#?}"
    );
}

#[test]
fn a_sub_agents_turn_says_its_own_facts_on_its_first_item() {
    let calls = json!([
        text("Looking."),
        bash("c1", "make", Some(("ok", false))),
        text("Done.")
    ]);
    let timing = json!({"startedAtMs": 1_000, "completedAtMs": 3_000});
    let child = child_stamps(&presented(
        calls,
        (0..3)
            .map(|index| source(index, None, "t1", timing.clone()))
            .collect(),
    ));
    let facts: Vec<Option<(Option<u64>, Option<TurnEnd>)>> = child
        .iter()
        .map(|turn| {
            turn.facts
                .as_ref()
                .map(|facts| (facts.duration_ms, facts.end))
        })
        .collect();
    assert_eq!(
        facts,
        [Some((Some(2_000), Some(TurnEnd::Finished))), None, None],
        "{child:#?}"
    );
}

/// A turn with no prompt of its own stays a leading row when its card
/// holds a resumed round: the agent's prompt is no prompt of the turn.
#[test]
fn a_sub_agents_own_prompt_leaves_a_leading_row_leading() {
    let mut messages = presented(
        json!([text("First."), text("Go on."), text("Second.")]),
        vec![
            source(0, Some(("r1", false)), "t1", Value::Null),
            source(1, Some(("r2", true)), "t2", Value::Null),
            source(2, Some(("r3", false)), "t2", Value::Null),
        ],
    );
    messages.remove(0);
    let containers = encode_containers(&messages, None);
    let parts: Vec<u32> = stamps(&containers)
        .iter()
        .map(|(_, turn)| turn.part)
        .collect();
    // The card and the parent's answer, part 0 of the turn; the agent's
    // two rounds each from part 0 again.
    assert_eq!(parts, [0, 0, 0, 0, 0]);
    let items: Vec<_> = containers.into_iter().flatten().collect();
    let (rows, _) = crate::turn_rows::group(crate::session_state::SessionState::new().diff(&items));
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0].origin, TurnOrigin::Leading);
}
