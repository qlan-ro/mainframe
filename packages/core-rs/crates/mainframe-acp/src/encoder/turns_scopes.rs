//! A sub-agent's own items, stamped by its own transcript's rules (#467).
//!
//! A sub-agent's steps ride under its card, in the parent's containers, and
//! keep the parent turn's `id` (rows group by it). Everything else their
//! stamps carry is read over the card's own items, by the rules a top-level
//! turn is read by: `part` (from 0 at each of its prompts), `role` and
//! `liveRole` (its answer is its last run of prose), `outcome` on a failed step, `child` on a nested card,
//! `absorbedBy` on a skill load or task result its own items show, and
//! `facts` on the first item of each of its turns. Its items are grouped
//! into records by `containerId`; a turn begins at each prompt record (a
//! resumed round), and a delivered task result opens the next part. Each
//! nested card is a scope of its own.

use std::collections::HashMap;

use mainframe_types::acp::extensions::{TurnItemMeta, TurnRole};

use super::answers::mark_answers;
use super::cards::TaskCards;
use super::fold;
use serde_json::{Map, Value};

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
    }
}

/// A scope's items, in order, with the container each sits in.
type Members<'a> = Vec<(usize, &'a ChildItem)>;

/// Restamp every sub-agent item of a turn in `stamps` (per container, per
/// item) from its own scope, reading `contributions` (one per container).
pub(super) fn stamp_scopes(
    contributions: &[Contribution],
    cards: &TaskCards<'_>,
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
        let records = records(&scopes[parent]);
        for turn in turns(&records) {
            stamp_turn(&records[turn], cards, now_ms, stamps);
        }
    }
}

/// A scope's items split into records: consecutive items of one record and
/// one kind (a skill's loaded text can share its record with prose).
fn records<'a>(members: &Members<'a>) -> Vec<Members<'a>> {
    let mut out: Vec<Members<'a>> = Vec::new();
    for &(container, child) in members {
        let same =
            out.last()
                .and_then(|record| record.last())
                .is_some_and(|&(last_container, last)| {
                    last_container == container
                        && last.record == child.record
                        && last.kind == child.kind
                });
        match out.last_mut() {
            Some(record) if same => record.push((container, child)),
            _ => out.push(vec![(container, child)]),
        }
    }
    out
}

fn kind_of<'a>(record: &Members<'a>) -> &'a Kind {
    &record[0].1.kind
}

fn is_task_result(kind: &Kind) -> bool {
    matches!(kind, Kind::Prompt { task_results } if !task_results.is_empty())
}

/// The scope's turns as ranges of `records`: one begins at each prompt that
/// is no delivered task result, and records before the first lead.
fn turns(records: &[Members<'_>]) -> Vec<std::ops::Range<usize>> {
    let mut starts: Vec<usize> = (0..records.len())
        .filter(|&at| {
            let kind = kind_of(&records[at]);
            matches!(kind, Kind::Prompt { .. }) && !is_task_result(kind)
        })
        .collect();
    if starts.first() != Some(&0) {
        starts.insert(0, 0);
    }
    starts
        .iter()
        .enumerate()
        .map(|(index, &start)| start..starts.get(index + 1).copied().unwrap_or(records.len()))
        .filter(|turn| !turn.is_empty())
        .collect()
}

/// Stamp one turn of a scope: `records` as its containers.
fn stamp_turn(
    records: &[Members<'_>],
    cards: &TaskCards<'_>,
    now_ms: u64,
    stamps: &mut [Vec<TurnItemMeta>],
) {
    let facts: Vec<Vec<Fact>> = records
        .iter()
        .map(|record| record.iter().map(|(_, child)| child.fact).collect())
        .collect();
    let contributions: Vec<Contribution> = records.iter().map(contribution).collect();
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
    records: &[Members<'_>],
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

#[cfg(test)]
#[path = "turns_scopes_tests.rs"]
mod tests;
#[cfg(test)]
#[path = "turns_scopes_tests_records.rs"]
mod tests_records;
