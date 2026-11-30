//! Where each item sits in its turn (#467): `ItemMeta.turn = {id, part, role}`.
//!
//! A turn is `turn_window`'s: the span from a visible user prompt to the next,
//! led by the compaction or provider-switch markers just before its prompt;
//! containers before the first prompt form a leading turn. Within a turn a
//! *part* starts at each provider turn the agent began by itself (a new
//! `turnGroup`, or a new top-level presentation turn) and at each steered
//! prompt (#526). Roles are structural, so live, replay and history agree:
//!
//! - `prompt`: the visible prompt and any steered one;
//! - `marker`: system containers and marker items (skill loads, compaction,
//!   provider switch, errors);
//! - `answer`: in a part that has ended (a later part follows, or a later turn
//!   does) its last run of prose; in the transcript's last part, the prose
//!   after its last step. Thinking and tool calls end a run;
//! - `work`: everything else, a sub-agent's own steps included.

use std::ops::Range;

use mainframe_types::acp::extensions::{TurnItemMeta, TurnRole};
use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use mainframe_types::transcript_presentation::TURN_GROUP_KEY;
use serde_json::Value;

use super::EncodedItem;
use crate::turn_window::{is_lead_marker, is_turn_start, turn_starts};

/// The id of the transcript's last turn, as `turn_spans` cuts it, reading
/// only that turn: scan back to the last prompt, then over the markers that
/// lead it.
pub fn last_turn_id(messages: &[DisplayMessage]) -> Option<String> {
    let first = match messages.iter().rposition(is_turn_start) {
        Some(mut first) => {
            while first > 0
                && !is_turn_start(&messages[first - 1])
                && is_lead_marker(&messages[first - 1])
            {
                first -= 1;
            }
            first
        }
        None => 0,
    };
    messages.get(first).map(|m| format!("turn:{}", m.id))
}

/// The spans `[start, end)` of every turn, in order, covering `messages`.
pub fn turn_spans(messages: &[DisplayMessage]) -> Vec<Range<usize>> {
    let starts = turn_starts(messages);
    let mut bounds: Vec<usize> = Vec::new();
    for (index, &start) in starts.iter().enumerate() {
        if !start {
            continue;
        }
        let mut first = index;
        while first > 0 && !starts[first - 1] && is_lead_marker(&messages[first - 1]) {
            first -= 1;
        }
        if bounds.last() != Some(&first) {
            bounds.push(first);
        }
    }
    if bounds.first() != Some(&0) {
        bounds.insert(0, 0);
    }
    let mut spans: Vec<Range<usize>> = bounds
        .windows(2)
        .map(|pair| pair[0]..pair[1])
        .filter(|span| !span.is_empty())
        .collect();
    if let Some(&last) = bounds.last()
        && last < messages.len()
    {
        spans.push(last..messages.len());
    }
    spans
}

fn flag(message: &DisplayMessage, key: &str) -> bool {
    message
        .metadata
        .as_ref()
        .and_then(|meta| meta.get(key))
        .and_then(Value::as_bool)
        == Some(true)
}

/// The provider turn an assistant container belongs to, when known.
fn group(message: &DisplayMessage) -> Option<String> {
    let meta = message.metadata.as_ref()?;
    if let Some(group) = meta.get(TURN_GROUP_KEY).and_then(Value::as_str) {
        return Some(group.to_string());
    }
    meta.get("presentationSources")?
        .get("sources")?
        .as_array()?
        .iter()
        .map(|source| &source["presentation"])
        .find(|p| p.get("parentToolUseId").is_none_or(Value::is_null))
        .and_then(|p| {
            Some(format!(
                "{}:{}",
                p["provider"].as_str()?,
                p["turnId"].as_str()?
            ))
        })
}

/// Positions `(container, item)` of a part's own steps and prose, in order.
type Steps = Vec<(usize, usize)>;

/// Stamp every item of the turn `messages[span]` (encoded as `containers`,
/// one per message of the span). The transcript's last turn keeps its last
/// part open.
pub fn annotate(
    messages: &[DisplayMessage],
    span: Range<usize>,
    containers: &mut [Vec<EncodedItem>],
) {
    let facts: Vec<Vec<Fact>> = containers
        .iter()
        .map(|items| items.iter().map(fact).collect())
        .collect();
    let stamps = stamps(messages, span, &facts);
    for (items, container_stamps) in containers.iter_mut().zip(stamps) {
        for (item, turn) in items.iter_mut().zip(container_stamps) {
            stamp(item, turn);
        }
    }
}

/// The stamp each item of the turn `messages[span]` gets, from its items'
/// facts (one list per container of the span): what `annotate` writes.
pub(crate) fn stamps(
    messages: &[DisplayMessage],
    span: Range<usize>,
    facts: &[Vec<Fact>],
) -> Vec<Vec<TurnItemMeta>> {
    let Some(first) = messages.get(span.start) else {
        return Vec::new();
    };
    let id = format!("turn:{}", first.id);
    let last = span.end >= messages.len();
    let (mut roles, parts) = classify(messages, span.start, facts);
    mark_answers(&parts, facts, &mut roles, last);
    roles
        .into_iter()
        .map(|container_roles| {
            container_roles
                .into_iter()
                .map(|(part, role)| TurnItemMeta {
                    id: id.clone(),
                    part,
                    role,
                })
                .collect()
        })
        .collect()
}

/// Whether `message` (at `offset` in its turn) begins a new part: a steered
/// prompt, or a reply from a provider turn other than the open one.
fn starts_part(message: &DisplayMessage, offset: usize, open_group: &mut Option<String>) -> bool {
    match message.r#type {
        DisplayMessageType::User => offset > 0 && flag(message, "steered"),
        DisplayMessageType::Assistant => match group(message) {
            Some(key) => {
                let changed = open_group.as_ref().is_some_and(|open| *open != key);
                *open_group = Some(key);
                changed
            }
            None => false,
        },
        _ => false,
    }
}

/// Each item's part and provisional role, and each part's own steps.
fn classify(
    messages: &[DisplayMessage],
    start: usize,
    facts: &[Vec<Fact>],
) -> (Vec<Vec<(u32, TurnRole)>>, Vec<Steps>) {
    let mut roles = Vec::with_capacity(facts.len());
    let mut parts: Vec<Steps> = vec![Vec::new()];
    let mut open_group: Option<String> = None;
    for (offset, items) in facts.iter().enumerate() {
        let message = &messages[start + offset];
        if starts_part(message, offset, &mut open_group) {
            parts.push(Vec::new());
        }
        let part = (parts.len() - 1) as u32;
        let system = !matches!(
            message.r#type,
            DisplayMessageType::User | DisplayMessageType::Assistant
        );
        let container_roles = items
            .iter()
            .enumerate()
            .map(|(index, &item)| {
                let role = match item {
                    Fact::Prompt => TurnRole::Prompt,
                    _ if system || item == Fact::Marker => TurnRole::Marker,
                    _ => {
                        if item != Fact::Child {
                            parts[part as usize].push((offset, index));
                        }
                        TurnRole::Work
                    }
                };
                (part, role)
            })
            .collect();
        roles.push(container_roles);
    }
    (roles, parts)
}

/// Each part's answer: its last run of prose once it has ended, the prose
/// after its last step while it is the transcript's open part.
fn mark_answers(
    parts: &[Steps],
    facts: &[Vec<Fact>],
    roles: &mut [Vec<(u32, TurnRole)>],
    last: bool,
) {
    let last_part = parts.len() - 1;
    for (number, steps) in parts.iter().enumerate() {
        let prose = |&(c, i): &(usize, usize)| facts[c][i] == Fact::Prose;
        let mut end = steps.len();
        if !(last && number == last_part) {
            while end > 0 && !prose(&steps[end - 1]) {
                end -= 1;
            }
        }
        let mut begin = end;
        while begin > 0 && prose(&steps[begin - 1]) {
            begin -= 1;
        }
        for &(c, i) in &steps[begin..end] {
            roles[c][i].1 = TurnRole::Answer;
        }
    }
}

/// Annotate a full per-container encoding of `messages`.
pub(crate) fn annotate_all(messages: &[DisplayMessage], containers: &mut [Vec<EncodedItem>]) {
    for span in turn_spans(messages) {
        let slice = &mut containers[span.clone()];
        annotate(messages, span, slice);
    }
}

#[path = "turns_facts.rs"]
mod facts;
#[cfg(test)]
use facts::ns;
pub(crate) use facts::{Fact, fact, stamp, stamp_of};

#[path = "turns_touched.rs"]
mod touched;
pub use touched::covering;

#[path = "turns_live.rs"]
mod live;
pub use live::LiveTurns;

#[cfg(test)]
#[path = "turns_tests.rs"]
mod tests;
