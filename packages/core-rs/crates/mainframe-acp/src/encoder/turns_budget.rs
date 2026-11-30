//! The roles a window's size budget measures (`TurnIndex::fit`).
//!
//! The turn facts changed some roles: event calls became `marker`, prose they
//! split became one answer, and a turn's last part reads by the ended rule
//! with `liveRole` beside it. A window at its byte limit must still pick the
//! turns it picked before, so the budget measures each `role` by the earlier
//! rule: event calls are steps, and the transcript's last part reads open
//! (its answer is the prose after its last step).

use std::ops::Range;

use mainframe_types::acp::extensions::MAINFRAME_META_NAMESPACE;
use mainframe_types::display::DisplayMessage;

use super::super::{EncodedItem, encode_container};
use super::answers::answer;
use super::{Fact, budget_fact, classify, covering, turn_spans};

/// Per container of `containers` (the stamped encoding of
/// `messages[start..]`), the bytes its stamps' roles take by the budget's
/// rule minus the bytes they take as written. The turns cut by the range's
/// edges are read whole, encoding their containers outside it.
pub fn budget_role_bytes(
    messages: &[DisplayMessage],
    start: usize,
    containers: &[Vec<EncodedItem>],
) -> Vec<isize> {
    let range = start..start + containers.len();
    let span = covering(messages, range.clone());
    let facts: Vec<Vec<Fact>> = span
        .clone()
        .map(|index| match index.checked_sub(start) {
            Some(offset) if range.contains(&index) => {
                containers[offset].iter().map(budget_fact).collect()
            }
            _ => encode_container(&messages[index], None)
                .iter()
                .map(budget_fact)
                .collect(),
        })
        .collect();
    let mut out = vec![0; containers.len()];
    for turn in turn_spans(messages)
        .into_iter()
        .filter(|turn| turn.start >= span.start && turn.end <= span.end)
    {
        let turn_facts = &facts[turn.start - span.start..turn.end - span.start];
        let roles = budget_roles(messages, turn.clone(), turn_facts);
        for (offset, container_roles) in roles.into_iter().enumerate() {
            let index = turn.start + offset;
            if !range.contains(&index) {
                continue;
            }
            for (item, role) in containers[index - start].iter().zip(container_roles) {
                if let Some(written) = written_role(item) {
                    out[index - start] += role.len() as isize - written.len() as isize;
                }
            }
        }
    }
    out
}

/// The role names the budget gives the items of the turn `messages[span]`.
fn budget_roles(
    messages: &[DisplayMessage],
    span: Range<usize>,
    facts: &[Vec<Fact>],
) -> Vec<Vec<&'static str>> {
    let last = span.end >= messages.len();
    let (roles, parts) = classify(messages, span.start, facts);
    let mut names: Vec<Vec<&'static str>> = roles
        .iter()
        .map(|container| container.iter().map(|(_, role)| role_name(*role)).collect())
        .collect();
    let last_part = parts.len() - 1;
    for (number, steps) in parts.iter().enumerate() {
        let steps: Vec<(usize, usize)> = steps.iter().flatten().copied().collect();
        for &(c, i) in &steps[answer(&steps, facts, last && number == last_part)] {
            names[c][i] = "answer";
        }
    }
    names
}

fn role_name(role: mainframe_types::acp::extensions::TurnRole) -> &'static str {
    use mainframe_types::acp::extensions::TurnRole;
    match role {
        TurnRole::Prompt => "prompt",
        TurnRole::Work => "work",
        TurnRole::Marker => "marker",
        TurnRole::Answer => "answer",
    }
}

/// The role `item`'s stamp carries.
fn written_role(item: &EncodedItem) -> Option<&str> {
    let (EncodedItem::Message { meta, .. }
    | EncodedItem::Thought { meta, .. }
    | EncodedItem::ToolCall { meta, .. }) = item;
    meta.as_ref()?
        .get(MAINFRAME_META_NAMESPACE)?
        .get("turn")?
        .get("role")?
        .as_str()
}
