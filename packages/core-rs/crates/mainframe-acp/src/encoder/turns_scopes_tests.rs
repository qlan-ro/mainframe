//! A sub-agent's own items, stamped by its own transcript's rules.

use mainframe_types::acp::extensions::{StepOutcome, TurnChildKind, TurnItemMeta, TurnRole};
use mainframe_types::display::DisplayMessage;
use serde_json::{Value, json};

use crate::encoder::encode_containers;
use crate::encoder::turns::{LiveTurns, stamp_of};
use crate::history_window::encode_range;

pub(super) fn message(id: &str, kind: &str, content: Value) -> DisplayMessage {
    serde_json::from_value(json!({
        "id": id, "chatId": "c", "type": kind, "timestamp": "t",
        "content": content, "metadata": null,
    }))
    .unwrap()
}

pub(super) fn text(text: &str) -> Value {
    json!({"type": "text", "text": text})
}

pub(super) fn bash(id: &str, command: &str, result: Option<(&str, bool)>) -> Value {
    let mut call = json!({"type": "tool_call", "id": id, "name": "Bash",
        "input": {"command": command}, "category": "default"});
    if let Some((content, is_error)) = result {
        call["result"] = json!({"content": content, "isError": is_error});
    }
    call
}

pub(super) fn agent(id: &str, calls: Value) -> Value {
    json!({"type": "task_group", "agentId": id,
        "taskArgs": {"prompt": "look", "description": "Look"}, "calls": calls})
}

/// A turn whose agent failed a step, retried it, failed another for good,
/// started a nested agent and answered; the parent answers after it.
pub(super) fn transcript(child_calls: Value) -> Vec<DisplayMessage> {
    vec![
        message("u1", "user", json!([text("go")])),
        message(
            "a1",
            "assistant",
            json!([agent("p", child_calls), text("All done.")]),
        ),
    ]
}

pub(super) fn full_calls() -> Value {
    json!([
        text("Looking."),
        bash("c1", "make", Some(("boom", true))),
        bash("c2", "make", Some(("ok", false))),
        bash("c3", "lint", Some(("bad", true))),
        agent(
            "n",
            json!([
                bash("g1", "ls", Some(("nope", true))),
                text("Nested answer.")
            ])
        ),
        text("Found it."),
    ])
}

pub(super) fn stamps(
    containers: &[Vec<crate::encoder::EncodedItem>],
) -> Vec<(String, TurnItemMeta)> {
    containers
        .iter()
        .flatten()
        .map(|item| (item.id().to_string(), stamp_of(item).unwrap()))
        .collect()
}

/// The stamps of an agent's own transcript as the Agent tab's history page
/// encodes it: with each item's round.
pub(super) fn own_stamps(messages: &[DisplayMessage]) -> Vec<(String, TurnItemMeta)> {
    let mut containers = encode_containers(messages, None);
    crate::encoder::turns::stamp_agent_rounds(messages, 0, &mut containers);
    stamps(&containers)
}

pub(super) fn stamp<'a>(stamps: &'a [(String, TurnItemMeta)], id: &str) -> &'a TurnItemMeta {
    &stamps.iter().find(|(item, _)| item == id).unwrap().1
}

#[test]
fn a_sub_agents_items_carry_its_own_roles_and_outcomes() {
    let all = stamps(&encode_containers(&transcript(full_calls()), None));
    let ids: Vec<&str> = all.iter().map(|(id, _)| id.as_str()).collect();
    let card = stamp(&all, "tool:p");
    assert_eq!(
        (card.role, card.child),
        (TurnRole::Work, Some(TurnChildKind::Agent))
    );
    // Every child keeps the parent turn's place.
    for (_, turn) in &all {
        assert_eq!((turn.id.as_str(), turn.part), ("turn:u1", 0));
    }
    assert_eq!(stamp(&all, "tool:c1").outcome, Some(StepOutcome::Retried));
    assert_eq!(stamp(&all, "tool:c2").outcome, None);
    assert_eq!(stamp(&all, "tool:c3").outcome, Some(StepOutcome::Failed));
    let nested = stamp(&all, "tool:n");
    assert_eq!(
        (nested.role, nested.child),
        (TurnRole::Work, Some(TurnChildKind::Agent))
    );
    // The nested agent is a scope of its own: its failure is its own.
    assert_eq!(stamp(&all, "tool:g1").outcome, Some(StepOutcome::Failed));
    let roles: Vec<(&str, TurnRole, Option<TurnRole>)> = all
        .iter()
        .filter(|(id, _)| !id.starts_with("tool:"))
        .map(|(id, turn)| (id.as_str(), turn.role, turn.live_role))
        .collect();
    assert_eq!(roles.len(), 5, "{ids:?}");
    // Prose that a later step left behind is work; each scope's last run of
    // prose is its answer.
    assert_eq!(roles[0].1, TurnRole::Prompt);
    assert_eq!(roles[1].1, TurnRole::Work);
    assert_eq!(roles[2].1, TurnRole::Answer);
    assert_eq!(roles[3].1, TurnRole::Answer);
    assert_eq!(roles[4].1, TurnRole::Answer);
}

#[test]
fn a_sub_agents_skill_load_is_absorbed_by_its_own_skill_call() {
    let skill = json!({"type": "tool_call", "id": "s1", "name": "Skill",
        "input": {"skill": "review"}, "category": "default",
        "result": {"content": "loaded", "isError": false}});
    let loaded =
        json!({"type": "skill_loaded", "skillName": "review", "path": "p", "content": "c"});
    let all = stamps(&encode_containers(
        &transcript(json!([skill, loaded, text("Reviewed.")])),
        None,
    ));
    let absorbed: Vec<(&str, &Option<Vec<String>>)> = all
        .iter()
        .filter(|(_, turn)| turn.absorbed_by.is_some())
        .map(|(id, turn)| (id.as_str(), &turn.absorbed_by))
        .collect();
    assert_eq!(absorbed.len(), 1, "{all:#?}");
    assert_eq!(absorbed[0].1.as_deref(), Some(&["s1".to_string()][..]));
    assert_eq!(stamp(&all, "tool:s1").role, TurnRole::Marker);
}

/// The agent's steps arriving one by one: what a live client is sent
/// converges on the full encoding after every revision.
#[test]
fn streamed_sub_agent_steps_converge_on_the_full_encoding() {
    let mut steps: Vec<Vec<DisplayMessage>> = Vec::new();
    let calls = full_calls();
    let calls = calls.as_array().unwrap();
    for count in 1..=calls.len() {
        steps.push(transcript(Value::Array(calls[..count].to_vec())));
    }
    let mut client = encode_containers(&steps[0], None);
    let mut live = LiveTurns::seeded(&steps[0], &client);
    for pair in steps.windows(2) {
        let changed = (0..pair[1].len()).filter(|&i| pair[0].get(i) != Some(&pair[1][i]));
        for (ordinal, items) in live.apply(&pair[1], changed, None) {
            client[ordinal] = items;
        }
        assert_eq!(client, encode_containers(&pair[1], None));
    }
    let last = steps.last().unwrap();
    let streamed = stamps(&client);
    assert_eq!(streamed, stamps(&encode_containers(last, None)));
    assert_eq!(
        stamp(&streamed, "tool:c1").outcome,
        Some(StepOutcome::Retried)
    );
}

/// A history page holding the turn stamps its sub-agent as the full
/// encoding does.
#[test]
fn a_history_window_stamps_sub_agent_items_as_the_full_encoding() {
    let mut messages = transcript(full_calls());
    messages.push(message("u2", "user", json!([text("next")])));
    let page = encode_range(&messages, None, 1, 2);
    let full = encode_containers(&messages, None);
    let page = stamps(&page);
    assert_eq!(page, stamps(&full[1..2]));
    assert_eq!(stamp(&page, "tool:g1").outcome, Some(StepOutcome::Failed));
}

/// What the Agent tab's history page sends (the agent's own transcript,
/// encoded on its own) and the card's steps in the parent agree on every
/// stamp but the place.
#[test]
fn a_cards_steps_carry_the_stamps_of_the_agents_own_transcript() {
    let inline = stamps(&encode_containers(&transcript(full_calls()), None));
    let own = own_stamps(&[
        message("p0", "user", json!([text("look")])),
        message("p1", "assistant", full_calls()),
    ]);
    // Everything but the place and the turn's facts (its first item differs).
    let read = |stamps: &[(String, TurnItemMeta)]| -> Vec<TurnItemMeta> {
        stamps
            .iter()
            .map(|(_, turn)| TurnItemMeta {
                id: String::new(),
                part: 0,
                facts: None,
                ..turn.clone()
            })
            .collect()
    };
    // Inline: the prompt, the card, the agent's items, the parent's answer.
    let steps = &inline[2..inline.len() - 1];
    assert_eq!(read(steps), read(&own[1..]));
}
