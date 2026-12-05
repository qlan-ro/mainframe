//! A turn's facts, folded from its containers' contributions
//! (`turn_facts.rs`): what each item's stamp carries besides its place.

use std::collections::{BTreeMap, HashMap, HashSet};

use mainframe_types::acp::extensions::{
    StepOutcome, TurnChildKind, TurnCompletion, TurnEnd, TurnFacts,
};
use mainframe_types::transcript_presentation::PresentationState;

#[path = "turn_facts_timing.rs"]
mod timing;
use timing::duration;

use super::cards::TaskCards;
use super::turn_facts::{Contribution, Kind, Status, Unit};

/// What one item's stamp carries besides its place.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Extras {
    pub outcome: Option<StepOutcome>,
    pub child: Option<TurnChildKind>,
    pub absorbed_by: Option<Vec<String>>,
    pub completes: Option<Vec<TurnCompletion>>,
}

impl Read {
    /// What item `item` of container `container` carries besides its place.
    pub fn take(&mut self, container: usize, item: usize) -> Extras {
        let mut extras = self.items.remove(&(container, item)).unwrap_or_default();
        extras.absorbed_by = self.absorbed.get(&container).cloned();
        if extras.completes.is_none() {
            extras.completes = self.completes.get(&container).cloned();
        }
        extras
    }
}

/// A turn's facts: per container, per item, its extras; and the whole
/// turn's own, for its first item.
#[derive(Debug, Default)]
pub(crate) struct Read {
    /// Extras by `(container, item)`, only where there are any.
    items: BTreeMap<(usize, usize), Extras>,
    /// Calls that show a container, by container.
    absorbed: BTreeMap<usize, Vec<String>>,
    /// Earlier work a container says ended, by container (`turn_facts_ends.rs`).
    completes: BTreeMap<usize, Vec<TurnCompletion>>,
    pub facts: Option<TurnFacts>,
}

/// Read a turn from its containers' `contributions`, linking task results
/// to their cards through `cards` (the whole encoded list's). `now_ms` bounds
/// the timestamps a timing may carry.
pub(crate) fn read(contributions: &[Contribution], cards: &TaskCards<'_>, now_ms: u64) -> Read {
    let (mut items, absorbed) = collect(contributions, cards);
    mark_outcomes(contributions, &mut items);
    let completes = mark_ends(contributions, cards, &mut items);
    let facts = turn_facts(contributions, now_ms);
    Read {
        items,
        absorbed,
        completes,
        facts: (!facts.is_empty()).then_some(facts),
    }
}

/// Extras by `(container, item)`.
type ItemExtras = BTreeMap<(usize, usize), Extras>;
/// Calls that show a container, by container.
type Absorbed = BTreeMap<usize, Vec<String>>;

/// Each item's child kind, and the calls that show a container: a skill's
/// loaded text by its newest unclaimed call, a delivered result by its cards.
fn collect(contributions: &[Contribution], cards: &TaskCards<'_>) -> (ItemExtras, Absorbed) {
    let mut items = ItemExtras::new();
    let mut absorbed = Absorbed::new();
    // Each skill's calls no loaded text has claimed yet, newest last.
    let mut skills: HashMap<&str, Vec<&str>> = HashMap::new();
    for (offset, contribution) in contributions.iter().enumerate() {
        match &contribution.kind {
            Kind::Assistant => {
                for unit in &contribution.units {
                    let Some(tool) = &unit.tool else { continue };
                    if tool.child.is_some() {
                        items.entry((offset, unit.item)).or_default().child = tool.child;
                    }
                    if let Some(skill) = &tool.skill {
                        skills.entry(skill).or_default().push(&tool.call_id);
                    }
                }
            }
            Kind::System { skill: Some(skill) } => {
                // The newest call for the skill that no text has claimed.
                if let Some(call) = skills.get_mut(skill.as_str()).and_then(Vec::pop) {
                    absorbed.insert(offset, vec![call.to_string()]);
                }
            }
            Kind::Prompt { task_results } if !task_results.is_empty() => {
                let calls: Option<Vec<String>> = task_results
                    .iter()
                    .map(|task| cards.get(task).cloned())
                    .collect();
                if let Some(calls) = calls {
                    absorbed.insert(offset, calls);
                }
            }
            _ => {}
        }
    }
    (items, absorbed)
}

/// The ends each container carries: a delivered task's by the card that
/// launched it (a task no card names yet has no call to land on), a hidden
/// prompt's by its call; a call's own end on its item.
fn mark_ends(
    contributions: &[Contribution],
    cards: &TaskCards<'_>,
    items: &mut BTreeMap<(usize, usize), Extras>,
) -> BTreeMap<usize, Vec<TurnCompletion>> {
    let mut by_container = BTreeMap::new();
    for (offset, contribution) in contributions.iter().enumerate() {
        let ends = &contribution.ends;
        let tasks = ends.tasks.iter().filter_map(|(task, status)| {
            let call = cards.get(task)?.clone();
            Some(TurnCompletion::new(call, *status))
        });
        let all: Vec<TurnCompletion> = tasks.chain(ends.calls.iter().cloned()).collect();
        if !all.is_empty() {
            by_container.insert(offset, all);
        }
        for (item, end) in &ends.items {
            items.entry((offset, *item)).or_default().completes = Some(vec![end.clone()]);
        }
    }
    by_container
}

/// A failed step is retried when a later step made the same call and it
/// succeeded; one that only started in the background proves nothing.
fn mark_outcomes(contributions: &[Contribution], items: &mut BTreeMap<(usize, usize), Extras>) {
    let steps = || {
        contributions
            .iter()
            .enumerate()
            .flat_map(|(offset, contribution)| {
                contribution
                    .units
                    .iter()
                    .filter_map(move |unit| {
                        unit.tool.as_ref().map(|tool| (offset, unit.item, tool))
                    })
                    .filter(|(_, _, tool)| !tool.marker)
            })
    };
    if !steps().any(|(_, _, tool)| tool.status == Status::Failed) {
        return;
    }
    let all: Vec<_> = steps().collect();
    let mut recovered = HashSet::new();
    for (offset, item, tool) in all.into_iter().rev() {
        match tool.status {
            Status::Success if !tool.launched_only => {
                recovered.insert(tool.retry_key);
            }
            Status::Failed => {
                items.entry((offset, item)).or_default().outcome =
                    Some(if recovered.contains(&tool.retry_key) {
                        StepOutcome::Retried
                    } else {
                        StepOutcome::Failed
                    });
            }
            _ => {}
        }
    }
}

fn is_open(unit: &Unit) -> bool {
    unit.tool
        .as_ref()
        .is_some_and(|tool| tool.status == Status::Running)
}

/// The whole turn's facts: duration, cost and the end its items say.
fn turn_facts(contributions: &[Contribution], now_ms: u64) -> TurnFacts {
    let assistant: Vec<(usize, &Contribution)> = contributions
        .iter()
        .enumerate()
        .filter(|(_, c)| c.kind == Kind::Assistant)
        .collect();
    let units: Vec<&Unit> = assistant.iter().flat_map(|(_, c)| &c.units).collect();
    let sum = |values: Vec<f64>| (!values.is_empty()).then(|| values.iter().sum::<f64>());
    TurnFacts {
        duration_ms: duration(&units, &assistant, now_ms),
        cost_usd: sum(assistant.iter().filter_map(|(_, c)| c.cost_usd).collect()),
        end: end(contributions, &assistant, &units),
    }
}

/// How its last provider turn ended, from its own items: none while a step
/// with no provider turn has no outcome, or when nothing says.
fn end(
    contributions: &[Contribution],
    assistant: &[(usize, &Contribution)],
    units: &[&Unit],
) -> Option<TurnEnd> {
    if units.iter().any(|u| u.presentation.is_none() && is_open(u)) {
        return None;
    }
    let said = assistant.iter().rev().find(|(_, c)| !c.units.is_empty());
    let (last_offset, last) = said.or(assistant.last())?;
    let error_after = contributions
        .iter()
        .enumerate()
        .skip(last_offset + 1)
        .any(|(_, c)| c.kind == Kind::Error);
    let placed = last.units.iter().any(|u| u.presentation.is_some());
    // Each provider turn's last state and whether a step of it is open, in
    // the order the turns first appear (the last one says how it ended).
    let mut turns: Vec<(PresentationState, bool)> = Vec::new();
    let mut at: HashMap<&str, usize> = HashMap::new();
    if placed {
        for unit in units {
            let Some(p) = &unit.presentation else {
                continue;
            };
            let open = is_open(unit);
            let index = *at.entry(p.turn_id.as_str()).or_insert_with(|| {
                turns.push((p.state, false));
                turns.len() - 1
            });
            turns[index].0 = p.state;
            turns[index].1 |= open;
        }
    }
    let state = turns.last().map(|(state, _)| *state);
    match state {
        Some(PresentationState::Failed) => return Some(TurnEnd::Error),
        Some(PresentationState::Cancelled) => return Some(TurnEnd::Stopped),
        _ if error_after => return Some(TurnEnd::Error),
        _ => {}
    }
    let cut = |s: PresentationState| {
        matches!(
            s,
            PresentationState::Cancelled | PresentationState::Failed | PresentationState::Invalid
        )
    };
    let whole = turns
        .iter()
        .all(|(s, open)| *s == PresentationState::Completed || (!cut(*s) && !open));
    (state == Some(PresentationState::Completed) && whole).then_some(TurnEnd::Finished)
}
