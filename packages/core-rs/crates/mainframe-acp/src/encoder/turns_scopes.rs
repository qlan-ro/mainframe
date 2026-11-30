//! A sub-agent's own items, stamped by its own transcript's rules (#467).
//!
//! A sub-agent's steps ride under its card, in the parent's containers, and
//! keep the parent turn's `id` (rows group by it). Everything else their
//! stamps carry is read over the card's own items, by the rules a top-level
//! turn is read by: `part` (from 0 at each of its rounds), `role` and
//! `liveRole` (each round's answer is its last run of prose), `outcome` on a
//! failed step, `child` on a nested card, `absorbedBy` on a skill load or
//! task result its own items show, `facts` on the first item of each round,
//! and `round` (the round's number in the agent's own transcript: the
//! round's ordinal in the scope, from the round a resuming card's facts
//! give) on every item. Its items
//! are grouped into records by `containerId`.
//!
//! A round begins where the sub-agent was given input again: at a prompt
//! record (Claude records a resumed round's prompt) or at a provider turn of
//! its own (Codex renders no child prompt; each `sendInput` or `resumeAgent`
//! round is a turn of the child's thread, live and in history). Items group
//! into rounds by the provider turn they name, in the order the turns first
//! appear, so a turn's late item still joins its own round; an item that
//! names none stays with the one before it.
//! A delivered task result opens the next part. Task results link to cards
//! the scope's own items show, as the agent's own transcript reads them. Each
//! nested card is a scope of its own.

use std::collections::HashMap;

use mainframe_types::acp::extensions::{TurnItemMeta, TurnRole};
use mainframe_types::display::DisplayMessage;

use serde_json::{Map, Value};

use super::answers::mark_answers;
use super::cards::{CardIndex, TaskCards};
use super::fold;

use super::super::{EncodedItem, ItemRole};
use super::turn_facts::{
    Contribution, Kind, Unit, bare, push_units, str_at, task_results, text_of,
};
use super::{Fact, Steps, scope_fact};

/// A sub-agent's own item, as its sub-agent's facts read it: by the rules a
/// top-level item is read by, within the card that launched it.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ChildItem {
    /// The item, in its container.
    pub item: usize,
    /// The card's call (`parentToolCallId`): the scope it belongs to.
    pub parent: String,
    /// The sub-agent's own record it came from (`containerId`).
    pub record: Option<String>,
    pub fact: Fact,
    /// What its record is; `Assistant` for a step or prose.
    pub kind: Kind,
    pub units: Vec<Unit>,
    /// The sub-agent's own provider turn its parts are presented under.
    pub round: Option<String>,
}

pub(super) fn child_item(
    index: usize,
    item: &EncodedItem,
    ns: &Map<String, Value>,
    parent: &str,
) -> ChildItem {
    let kind = if let Some(skill) = ns.get("skillLoaded") {
        Kind::System {
            skill: str_at(skill, "skillName").map(bare),
        }
    } else if ns.contains_key("errorText") {
        Kind::Error
    } else if ns.get("kind").and_then(Value::as_str) == Some("system") {
        Kind::System { skill: None }
    } else if let EncodedItem::Message {
        role: ItemRole::User,
        content,
        ..
    } = item
    {
        Kind::Prompt {
            task_results: task_results(&text_of(content)),
        }
    } else {
        Kind::Assistant
    };
    let mut units = Vec::new();
    if kind == Kind::Assistant {
        push_units(&mut units, index, item, ns);
    }
    let round = units
        .iter()
        .find_map(|unit| unit.presentation.as_ref())
        .map(|p| format!("{}:{}", p.provider, p.turn_id));
    ChildItem {
        item: index,
        parent: parent.to_string(),
        record: ns
            .get("containerId")
            .and_then(Value::as_str)
            .map(String::from),
        fact: scope_fact(item),
        kind,
        units,
        round,
    }
}

/// A scope's items, in order, with the container each sits in.
type Members<'a> = Vec<(usize, &'a ChildItem)>;

/// Restamp every sub-agent item of a turn in `stamps` (per container, per
/// item) from its own scope, reading `contributions` (one per container of
/// the turn's `messages`).
pub(super) fn stamp_scopes(
    messages: &[DisplayMessage],
    contributions: &[Contribution],
    now_ms: u64,
    stamps: &mut [Vec<TurnItemMeta>],
) {
    let mut order: Vec<&str> = Vec::new();
    let mut scopes: HashMap<&str, Members<'_>> = HashMap::new();
    for (container, contribution) in contributions.iter().enumerate() {
        for child in &contribution.children {
            scopes
                .entry(child.parent.as_str())
                .or_insert_with(|| {
                    order.push(child.parent.as_str());
                    Vec::new()
                })
                .push((container, child));
        }
    }
    for parent in order {
        let members = &scopes[parent];
        let index = cards(members);
        let cards = TaskCards::Kept(&index);
        let records = records(members);
        let first = first_round(messages, parent);
        for (round, turn) in turns(&records).into_iter().enumerate() {
            let turn: Vec<&Members<'_>> = turn.into_iter().map(|at| &records[at]).collect();
            stamp_turn(
                &turn,
                first.saturating_add(round as u32),
                &cards,
                now_ms,
                stamps,
            );
        }
    }
}

/// The agent's round its card's first round is: 0 for a launch, the number
/// a resuming card's facts give (Claude routes each `SendMessage` round to
/// its own card), so a card's steps number rounds as the agent's own
/// transcript does.
fn first_round(messages: &[DisplayMessage], parent: &str) -> u32 {
    let call = parent.strip_prefix("tool:").unwrap_or(parent);
    messages
        .iter()
        .find_map(|message| {
            let facts = message.metadata.as_ref()?.get("subagentFacts")?;
            facts.get(call)?.get("round")?.as_u64()
        })
        .map_or(0, |round| u32::try_from(round).unwrap_or(u32::MAX))
}

/// The task cards a scope's own items show, in order (the last card for a
/// task wins): kept across its rounds, as its own transcript's index is.
fn cards(members: &Members<'_>) -> CardIndex {
    let tools = members
        .iter()
        .flat_map(|(_, child)| &child.units)
        .filter_map(|unit| unit.tool.as_ref());
    tools
        .filter_map(|tool| Some((tool.task.clone()?, tool.call_id.clone())))
        .collect()
}

/// Stamp one turn of a scope (the agent's `round`): `records` as its
/// containers.
fn stamp_turn(
    records: &[&Members<'_>],
    round: u32,
    cards: &TaskCards<'_>,
    now_ms: u64,
    stamps: &mut [Vec<TurnItemMeta>],
) {
    let facts: Vec<Vec<Fact>> = records
        .iter()
        .map(|record| record.iter().map(|(_, child)| child.fact).collect())
        .collect();
    let contributions: Vec<Contribution> = records.iter().map(|r| contribution(r)).collect();
    let (mut roles, parts) = classify(records, &facts);
    let live = mark_answers(&parts, &facts, &mut roles);
    let mut read = fold::read(&contributions, cards, now_ms);
    let mut turn_facts = read.facts.take();
    for (at, record) in records.iter().enumerate() {
        for (index, &(container, child)) in record.iter().enumerate() {
            let extras = read.take(at, index);
            let stamp = &mut stamps[container][child.item];
            (stamp.part, stamp.role) = roles[at][index];
            stamp.live_role = live.get(&(at, index)).copied();
            stamp.outcome = extras.outcome;
            stamp.child = extras.child;
            stamp.absorbed_by = extras.absorbed_by;
            stamp.facts = turn_facts.take();
            stamp.round = Some(round);
        }
    }
}

/// A record as one container's contribution, its units placed by their
/// position in the record.
fn contribution(record: &Members<'_>) -> Contribution {
    let units = record
        .iter()
        .enumerate()
        .flat_map(|(index, (_, child))| {
            child.units.iter().cloned().map(move |mut unit| {
                unit.item = index;
                unit
            })
        })
        .collect();
    Contribution {
        kind: kind_of(record).clone(),
        units,
        ..Contribution::default()
    }
}

/// Each item's provisional role and each part's own steps, as the top-level
/// pass reads a turn (`turns::classify`).
fn classify(
    records: &[&Members<'_>],
    facts: &[Vec<Fact>],
) -> (Vec<Vec<(u32, TurnRole)>>, Vec<Steps>) {
    let mut parts: Vec<Steps> = vec![Vec::new()];
    let mut roles = Vec::with_capacity(records.len());
    for (at, record) in records.iter().enumerate() {
        let kind = kind_of(record);
        if at > 0 && is_task_result(kind) {
            parts.push(Vec::new());
        }
        let part = (parts.len() - 1) as u32;
        let system = matches!(kind, Kind::System { .. } | Kind::Error);
        let record_roles = facts[at]
            .iter()
            .enumerate()
            .map(|(index, &fact)| {
                let role = match fact {
                    Fact::Prompt => TurnRole::Prompt,
                    _ if system || fact == Fact::Marker => TurnRole::Marker,
                    Fact::Ask => {
                        parts[part as usize].push(None);
                        TurnRole::Marker
                    }
                    _ => {
                        parts[part as usize].push(Some((at, index)));
                        TurnRole::Work
                    }
                };
                (part, role)
            })
            .collect();
        roles.push(record_roles);
    }
    (roles, parts)
}

#[path = "turns_scopes_rounds.rs"]
mod rounds;
use rounds::{is_task_result, kind_of, records, turns};
#[cfg(test)]
#[path = "turns_scopes_tests.rs"]
mod tests;
#[cfg(test)]
#[path = "turns_scopes_tests_around.rs"]
mod tests_around;
#[cfg(test)]
#[path = "turns_scopes_tests_order.rs"]
mod tests_order;
#[cfg(test)]
#[path = "turns_scopes_tests_records.rs"]
mod tests_records;
#[cfg(test)]
#[path = "turns_scopes_tests_round_ids.rs"]
mod tests_round_ids;
#[cfg(test)]
#[path = "turns_scopes_tests_rounds.rs"]
mod tests_rounds;
