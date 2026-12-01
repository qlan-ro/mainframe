//! Where each item sits in its turn (#467): `ItemMeta.turn = {id, part, role}`.
//!
//! A turn is `turn_window`'s: the span from a prompt to the next (a visible
//! user prompt, a delivered task result, or the first reply to a hidden prompt:
//! each a provider turn of its own), led by the compaction or provider-switch
//! markers just before it; containers before the first prompt form a leading
//! turn. Within a turn a *part* starts at each provider turn the agent began by
//! itself (a new `turnGroup`, or a new top-level presentation turn) and at each
//! steered prompt (#526). Roles are structural, so live, replay and history agree:
//!
//! - `prompt`: the visible prompt, steered prompts and delivered task results;
//! - `marker`: system containers, marker items (skill loads, compaction,
//!   provider switch, errors) and event calls (`Skill`, schedules, worktree
//!   moves, a question, a plan exit);
//! - `answer`: a part's last run of prose, and before each call that asks
//!   the user, the prose after the last step before it. Thinking and tool
//!   calls end a run, marker calls do not. While a turn runs the desktop
//!   reads its last part's answer as the prose after its last step instead;
//!   items whose role differs then carry `liveRole` (`turns_answers.rs`);
//! - `work`: everything else.
//!
//! The stamp also carries the turn's facts (`turn_facts*.rs`); a sub-agent's
//! items get theirs from its own scope (`turns_scopes.rs`).

use std::ops::Range;

use mainframe_types::acp::extensions::{TurnItemMeta, TurnRole};
use mainframe_types::display::{DisplayMessage, DisplayMessageType};
use mainframe_types::transcript_presentation::TURN_GROUP_KEY;
use serde_json::Value;

use super::EncodedItem;
use crate::turn_window::{
    UserContainer, is_lead_marker, is_turn_start, turn_starts, user_container,
};

/// The id of the transcript's last turn, as `turn_spans` cuts it, reading
/// only that turn: scan back to the last prompt, then over the markers that
/// lead it.
pub fn last_turn_id(messages: &[DisplayMessage]) -> Option<String> {
    let first = match (0..messages.len()).rposition(|index| is_turn_start(messages, index)) {
        Some(mut first) => {
            while first > 0
                && !is_turn_start(messages, first - 1)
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

/// Positions `(container, item)` of a part's own steps and prose, in order;
/// `None` where a call asks the user, which ends an answer before it.
pub(crate) type Steps = Vec<Option<(usize, usize)>>;

/// Stamp every item of the turn `messages[span]` (encoded as `containers`,
/// one per message of the span). `cards` indexes the whole encoded list's task
/// cards.
pub(crate) fn annotate(
    messages: &[DisplayMessage],
    span: Range<usize>,
    containers: &mut [Vec<EncodedItem>],
    cards: &TaskCards<'_>,
) {
    let facts: Vec<Vec<Fact>> = containers
        .iter()
        .map(|items| items.iter().map(fact).collect())
        .collect();
    let contributions: Vec<Contribution> =
        containers.iter().map(|items| contribution(items)).collect();
    let stamps = stamps(messages, span, &facts, &contributions, cards);
    for (items, container_stamps) in containers.iter_mut().zip(stamps) {
        for (item, turn) in items.iter_mut().zip(container_stamps) {
            stamp(item, turn);
        }
    }
}

/// The stamp each item of the turn `messages[span]` gets, from its items'
/// role facts and its containers' contributions (one per container of the
/// span): what `annotate` writes. The turn's own facts ride its first item;
/// `cards` links task results to their cards.
pub(crate) fn stamps(
    messages: &[DisplayMessage],
    span: Range<usize>,
    facts: &[Vec<Fact>],
    contributions: &[Contribution],
    cards: &TaskCards<'_>,
) -> Vec<Vec<TurnItemMeta>> {
    let Some(first) = messages.get(span.start) else {
        return Vec::new();
    };
    let id = format!("turn:{}", first.id);
    let (mut roles, parts) = classify(messages, span.start, facts);
    let live = mark_answers(&parts, facts, &mut roles);
    let now = now_ms();
    let mut read = fold::read(contributions, cards, now);
    let mut turn_facts = read.facts.take();
    let mut out: Vec<Vec<TurnItemMeta>> = roles
        .into_iter()
        .enumerate()
        .map(|(container, container_roles)| {
            container_roles
                .into_iter()
                .enumerate()
                .map(|(item, (part, role))| {
                    let extras = read.take(container, item);
                    TurnItemMeta {
                        live_role: live.get(&(container, item)).copied(),
                        outcome: extras.outcome,
                        child: extras.child,
                        absorbed_by: extras.absorbed_by,
                        completes: extras.completes,
                        facts: turn_facts.take(),
                        ..TurnItemMeta::new(id.clone(), part, role)
                    }
                })
                .collect()
        })
        .collect();
    let turn = messages.get(span).unwrap_or_default();
    scopes::stamp_scopes(turn, contributions, now, &mut out);
    out
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_millis() as u64)
}

/// Whether `message` (at `offset` in its turn) begins a new part: a steered
/// prompt, or a reply from a provider turn other than the open one. A
/// delivered task result opens a turn of its own (`turn_window::is_turn_start`).
fn starts_part(message: &DisplayMessage, offset: usize, open_group: &mut Option<String>) -> bool {
    match message.r#type {
        DisplayMessageType::User => match user_container(message) {
            Some(UserContainer::Steered) => offset > 0,
            _ => false,
        },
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
                    Fact::Ask => {
                        parts[part as usize].push(None);
                        TurnRole::Marker
                    }
                    _ => {
                        if item != Fact::Child {
                            parts[part as usize].push(Some((offset, index)));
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

/// Annotate a full per-container encoding of `messages`.
pub(crate) fn annotate_all(messages: &[DisplayMessage], containers: &mut [Vec<EncodedItem>]) {
    let cards = TaskCards::of(messages);
    for span in turn_spans(messages) {
        let slice = &mut containers[span.clone()];
        annotate(messages, span, slice, &cards);
    }
}

#[path = "turns_facts.rs"]
mod facts;
#[cfg(test)]
use facts::ns;
pub use facts::restamped;
pub(crate) use facts::{Fact, budget_fact, fact, scope_fact, stamp, stamp_of};

#[path = "turns_answers.rs"]
mod answers;
use answers::mark_answers;

#[path = "turn_facts.rs"]
mod turn_facts;
pub(crate) use turn_facts::{Contribution, contribution};
#[path = "turn_facts_cards.rs"]
mod cards;
#[path = "turn_facts_fold.rs"]
mod fold;
pub(crate) use cards::TaskCards;

#[path = "turns_agent_rounds.rs"]
mod agent_rounds;
#[path = "turns_budget.rs"]
mod budget;
#[path = "turns_scopes.rs"]
mod scopes;
pub use agent_rounds::stamp_agent_rounds;
pub use budget::budget_role_bytes;

#[path = "turns_touched.rs"]
mod touched;
pub use touched::covering;

#[path = "turns_live.rs"]
mod live;
pub use live::LiveTurns;

#[cfg(test)]
#[path = "turns_tests.rs"]
mod tests;
