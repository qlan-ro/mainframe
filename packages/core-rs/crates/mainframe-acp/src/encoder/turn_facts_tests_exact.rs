//! The facts match the desktop's rules exactly: argument equality, the
//! presentation coverage rule, background launches and skill names.

use mainframe_types::acp::extensions::{StepOutcome, TurnItemMeta};
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use crate::encoder::encode_containers;
use crate::encoder::turns::stamp_of;

fn message(id: &str, kind: &str, content: Value, meta: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": "t",
        "content": content, "metadata": meta,
    }))
    .unwrap()
}

fn user(id: &str) -> DisplayMessage {
    message(
        id,
        "user",
        json!([{"type": "text", "text": "go"}]),
        json!(null),
    )
}

fn call(id: &str, name: &str, input: Value, result: (&str, bool)) -> Value {
    json!({"type": "tool_call", "id": id, "name": name, "input": input, "category": "default",
        "result": {"content": result.0, "isError": result.1}})
}

fn stamps(messages: &[DisplayMessage]) -> Vec<(String, TurnItemMeta)> {
    encode_containers(messages, None)
        .into_iter()
        .flatten()
        .map(|item| (item.id().to_string(), stamp_of(&item).unwrap()))
        .collect()
}

fn outcome(messages: &[DisplayMessage], id: &str) -> Option<StepOutcome> {
    stamps(messages)
        .into_iter()
        .find(|(item, _)| item == id)
        .unwrap()
        .1
        .outcome
}

/// A failed call, then a successful one: whether the first counts as retried.
fn retried_by(failed: Value, then: Value) -> Option<StepOutcome> {
    let messages = vec![
        user("u1"),
        message(
            "a1",
            "assistant",
            json!([
                call("t1", "Edit", failed, ("boom", true)),
                call("t2", "Edit", then, ("ok", false)),
            ]),
            json!(null),
        ),
    ];
    outcome(&messages, "tool:t1")
}

#[test]
fn arguments_compare_as_the_desktop_compares_them() {
    // JSON.stringify keeps `false` and `null` apart.
    assert_eq!(
        retried_by(json!({"flag": false}), json!({"flag": null})),
        Some(StepOutcome::Failed)
    );
    // A JavaScript number is one value however it is written.
    assert_eq!(
        retried_by(json!({"n": 1, "k": [2.0]}), json!({"k": [2], "n": 1.0})),
        Some(StepOutcome::Retried)
    );
    assert_eq!(
        retried_by(json!({"n": 0}), json!({"n": false})),
        Some(StepOutcome::Failed)
    );
}

#[test]
fn a_command_backgrounded_past_the_first_200_characters_proves_nothing() {
    let moved = format!(
        "Command did not complete within {} and was moved to the background",
        "x".repeat(250)
    );
    let bash = json!({"command": "make"});
    let messages = vec![
        user("u1"),
        message(
            "a1",
            "assistant",
            json!([
                call("t1", "Bash", bash.clone(), ("boom", true)),
                call("t2", "Bash", bash, (&moved, false)),
            ]),
            json!(null),
        ),
    ];
    assert_eq!(outcome(&messages, "tool:t1"), Some(StepOutcome::Failed));
}

#[test]
fn a_skill_named_with_stray_whitespace_still_absorbs_its_text() {
    let messages = vec![
        user("u1"),
        message(
            "a1",
            "assistant",
            json!([call(
                "s1",
                "Skill",
                json!({"skill": " \tplugin:review\n"}),
                ("ok", false)
            )]),
            json!(null),
        ),
        message(
            "sys1",
            "system",
            json!([{"type": "skill_loaded", "skillName": "review", "path": "p", "content": "c"}]),
            json!(null),
        ),
    ];
    let got = stamps(&messages);
    let loaded = got.iter().find(|(id, _)| id.contains("sys1")).unwrap();
    assert_eq!(loaded.1.absorbed_by, Some(vec!["s1".to_string()]));
}

#[test]
fn prose_only_partly_tagged_carries_no_presentation() {
    let source = json!({"presentationSources": {"version": 1, "sources": [{
        "path": [0], "sourceMessageId": "s", "sourceBlockIndex": 0,
        "presentation": {"version": 1, "provider": "claude", "turnId": "p1",
            "state": "completed", "finalEligible": true,
            "timing": {"startedAtMs": 1_000, "completedAtMs": 4_000}},
    }]}, "turnDurationMs": 500});
    // One text block: its first leaf is tagged, its second is not.
    let messages = vec![
        user("u1"),
        message(
            "a1",
            "assistant",
            json!([{"type": "text", "text": "Intro. "}, {"type": "text", "text": "Answer."}]),
            source.clone(),
        ),
    ];
    let facts = stamps(&messages)[0].1.facts.clone().unwrap();
    // The desktop drops the uncovered block's presentation: no provider
    // turn timing and no end, only the stream time.
    assert_eq!(facts.duration_ms, Some(500));
    assert_eq!(facts.end, None);

    // Covered whole, the same source counts.
    let whole = vec![
        user("u1"),
        message(
            "a1",
            "assistant",
            json!([{"type": "text", "text": "Intro. Answer."}]),
            source,
        ),
    ];
    let facts = stamps(&whole)[0].1.facts.clone().unwrap();
    assert_eq!(facts.duration_ms, Some(3_000));
}

#[test]
fn a_window_measures_items_without_their_facts() {
    use crate::turn_window::Wire;
    let messages = vec![
        user("u1"),
        message(
            "a1",
            "assistant",
            json!([call(
                "t1",
                "Bash",
                json!({"command": "make"}),
                ("boom", true)
            )]),
            json!({"turnDurationMs": 500, "cost_usd": 0.5}),
        ),
    ];
    let stamped = encode_containers(&messages, None);
    let mut bare = stamped.clone();
    for item in bare.iter_mut().flatten() {
        let turn = stamp_of(item).unwrap();
        crate::encoder::turns::stamp(item, TurnItemMeta::new(turn.id, turn.part, turn.role));
    }
    assert_ne!(stamped, bare, "the stamps carry facts");
    let wire = Wire::new(false, true, messages.len());
    for (index, (with, without)) in stamped.iter().zip(&bare).enumerate() {
        assert_eq!(wire.bytes(index, with), wire.bytes(index, without));
    }
}
