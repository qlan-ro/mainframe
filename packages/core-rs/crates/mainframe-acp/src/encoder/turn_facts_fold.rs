//! A turn's facts, folded from its containers' contributions
//! (`turn_facts.rs`): what each item's stamp carries besides its place.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;

use mainframe_types::acp::extensions::{StepOutcome, TurnChildKind, TurnEnd, TurnFacts};
use mainframe_types::display::{DisplayContent, DisplayMessage, DisplayNode};
use mainframe_types::transcript_presentation::PresentationState;

#[path = "turn_facts_timing.rs"]
mod timing;
use timing::duration;

use super::turn_facts::{Contribution, DELEGATE_TOOL, Kind, Status, Unit, delegate_task_id};

/// What one item's stamp carries besides its place.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct Extras {
    pub outcome: Option<StepOutcome>,
    pub child: Option<TurnChildKind>,
    pub absorbed_by: Option<Vec<String>>,
}

impl Read {
    /// What item `item` of container `container` carries besides its place.
    pub fn take(&mut self, container: usize, item: usize) -> Extras {
        let mut extras = self.items.remove(&(container, item)).unwrap_or_default();
        extras.absorbed_by = self.absorbed.get(&container).cloned();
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
    pub facts: Option<TurnFacts>,
}

/// Every delegated task's card in `messages`: its call, by task id. The
/// card is the top-level `delegate_task` call whose result names the task.
fn cards(messages: &[DisplayMessage]) -> HashMap<String, String> {
    fn visit(content: &[DisplayContent], out: &mut HashMap<String, String>) {
        for entry in content {
            match entry {
                DisplayContent::Node(DisplayNode::ToolCall {
                    id,
                    name,
                    result: Some(result),
                    ..
                }) if name == DELEGATE_TOOL && !result.is_error => {
                    if let Some(task) = delegate_task_id(&result.content) {
                        out.insert(task, id.clone());
                    }
                }
                DisplayContent::Node(DisplayNode::ToolGroup { calls }) => visit(calls, out),
                _ => {}
            }
        }
    }
    let mut out = HashMap::new();
    for message in messages {
        visit(&message.content, &mut out);
    }
    out
}

/// Read the turn `messages[span]` from its containers' `contributions`. `now_ms` bounds the timestamps a timing may
/// carry.
pub(crate) fn read(
    messages: &[DisplayMessage],
    span: Range<usize>,
    contributions: &[Contribution],
    now_ms: u64,
) -> Read {
    let mut items: BTreeMap<(usize, usize), Extras> = BTreeMap::new();
    let mut absorbed: BTreeMap<usize, Vec<String>> = BTreeMap::new();
    let mut skills: Vec<(String, String, bool)> = Vec::new();
    let mut task_cards: Option<HashMap<String, String>> = None;
    for (offset, contribution) in contributions.iter().enumerate() {
        match &contribution.kind {
            Kind::Assistant => {
                for unit in &contribution.units {
                    let Some(tool) = &unit.tool else { continue };
                    if tool.child.is_some() {
                        items.entry((offset, unit.item)).or_default().child = tool.child;
                    }
                    if let Some(skill) = &tool.skill {
                        skills.push((tool.call_id.clone(), skill.clone(), false));
                    }
                }
            }
            Kind::System { skill: Some(skill) } => {
                let claim = skills
                    .iter_mut()
                    .rev()
                    .find(|(_, name, claimed)| !claimed && name == skill);
                if let Some((call, _, claimed)) = claim {
                    *claimed = true;
                    absorbed.insert(offset, vec![call.clone()]);
                }
            }
            Kind::Prompt { task_results } if !task_results.is_empty() => {
                let index =
                    task_cards.get_or_insert_with(|| cards(&messages[..span.start + offset]));
                let calls: Option<Vec<String>> = task_results
                    .iter()
                    .map(|task| index.get(task).cloned())
                    .collect();
                if let Some(calls) = calls {
                    absorbed.insert(offset, calls);
                }
            }
            _ => {}
        }
    }
    mark_outcomes(contributions, &mut items);
    let facts = turn_facts(contributions, now_ms);
    Read {
        items,
        absorbed,
        facts: (!facts.is_empty()).then_some(facts),
    }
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
    let mut turns: Vec<(&str, PresentationState, bool)> = Vec::new();
    if placed {
        for unit in units {
            let Some(p) = &unit.presentation else {
                continue;
            };
            let open = is_open(unit);
            match turns.iter_mut().find(|(id, _, _)| *id == p.turn_id) {
                Some(entry) => {
                    entry.1 = p.state;
                    entry.2 |= open;
                }
                None => turns.push((p.turn_id.as_str(), p.state, open)),
            }
        }
    }
    let state = turns.last().map(|(_, state, _)| *state);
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
        .all(|(_, s, open)| *s == PresentationState::Completed || (!cut(*s) && !open));
    (state == Some(PresentationState::Completed) && whole).then_some(TurnEnd::Finished)
}
