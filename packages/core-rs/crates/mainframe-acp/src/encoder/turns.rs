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

use mainframe_types::acp::extensions::{MAINFRAME_META_NAMESPACE, TurnItemMeta, TurnRole};
use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use mainframe_types::transcript_presentation::TURN_GROUP_KEY;
use serde_json::Value;

use super::{EncodedItem, ItemRole};
use crate::turn_window::{is_lead_marker, turn_starts};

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

fn ns(item: &EncodedItem) -> Option<&serde_json::Map<String, Value>> {
    match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => {
            meta.as_ref()?.get(MAINFRAME_META_NAMESPACE)?.as_object()
        }
    }
}

fn is_child(item: &EncodedItem) -> bool {
    ns(item).is_some_and(|ns| ns.contains_key("parentToolCallId"))
}

fn is_marker(item: &EncodedItem) -> bool {
    ns(item).is_some_and(|ns| {
        [
            "kind",
            "skillLoaded",
            "isCompacted",
            "compaction",
            "providerSwitch",
            "errorText",
        ]
        .iter()
        .any(|key| ns.contains_key(*key))
    })
}

fn is_prose(item: &EncodedItem) -> bool {
    matches!(
        item,
        EncodedItem::Message {
            role: ItemRole::Agent,
            ..
        }
    ) && !is_marker(item)
        && !is_child(item)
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
    let Some(first) = messages.get(span.start) else {
        return;
    };
    let id = format!("turn:{}", first.id);
    let last = span.end >= messages.len();
    let (mut roles, parts) = classify(messages, span.start, containers);
    mark_answers(&parts, containers, &mut roles, last);
    for (items, container_roles) in containers.iter_mut().zip(roles) {
        for (item, (part, role)) in items.iter_mut().zip(container_roles) {
            stamp(
                item,
                TurnItemMeta {
                    id: id.clone(),
                    part,
                    role,
                },
            );
        }
    }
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
    containers: &[Vec<EncodedItem>],
) -> (Vec<Vec<(u32, TurnRole)>>, Vec<Steps>) {
    let mut roles = Vec::with_capacity(containers.len());
    let mut parts: Vec<Steps> = vec![Vec::new()];
    let mut open_group: Option<String> = None;
    for (offset, items) in containers.iter().enumerate() {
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
            .map(|(index, item)| {
                let role = if matches!(
                    item,
                    EncodedItem::Message {
                        role: ItemRole::User,
                        ..
                    }
                ) {
                    TurnRole::Prompt
                } else if system || is_marker(item) {
                    TurnRole::Marker
                } else {
                    if !is_child(item) {
                        parts[part as usize].push((offset, index));
                    }
                    TurnRole::Work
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
    containers: &[Vec<EncodedItem>],
    roles: &mut [Vec<(u32, TurnRole)>],
    last: bool,
) {
    let last_part = parts.len() - 1;
    for (number, steps) in parts.iter().enumerate() {
        let prose = |&(c, i): &(usize, usize)| is_prose(&containers[c][i]);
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

fn stamp(item: &mut EncodedItem, turn: TurnItemMeta) {
    let meta = match item {
        EncodedItem::Message { meta, .. }
        | EncodedItem::Thought { meta, .. }
        | EncodedItem::ToolCall { meta, .. } => meta,
    };
    let Ok(value) = serde_json::to_value(turn) else {
        return;
    };
    let ns = meta
        .get_or_insert_with(|| serde_json::json!({ MAINFRAME_META_NAMESPACE: {} }))
        .as_object_mut()
        .and_then(|outer| {
            outer
                .entry(MAINFRAME_META_NAMESPACE)
                .or_insert_with(|| serde_json::json!({}))
                .as_object_mut()
        });
    if let Some(ns) = ns {
        ns.insert("turn".into(), value);
    }
}

/// Annotate a full per-container encoding of `messages`.
pub(crate) fn annotate_all(messages: &[DisplayMessage], containers: &mut [Vec<EncodedItem>]) {
    for span in turn_spans(messages) {
        let slice = &mut containers[span.clone()];
        annotate(messages, span, slice);
    }
}

#[path = "turns_touched.rs"]
mod touched;
pub use touched::{covering, encode_touched};

#[cfg(test)]
#[path = "turns_tests.rs"]
mod tests;
