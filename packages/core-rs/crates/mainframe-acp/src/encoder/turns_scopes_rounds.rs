//! A sub-agent's records and rounds (`turns_scopes.rs`): where its items
//! split into records, and which records each of its rounds holds.

use std::collections::HashMap;

use super::super::turn_facts::Kind;
use super::Members;

/// A scope's items split into records: consecutive items of one record and
/// one kind (a skill's loaded text can share its record with prose) and of
/// one provider turn. An item with no provider turn of its own changes
/// nothing: the turn a record's last known item names is the record's.
pub(super) fn records<'a>(members: &Members<'a>) -> Vec<Members<'a>> {
    let mut out: Vec<Members<'a>> = Vec::new();
    let mut known: Option<&str> = None;
    for &(container, child) in members {
        let round = child.round.as_deref();
        let same =
            out.last()
                .and_then(|record| record.last())
                .is_some_and(|&(last_container, last)| {
                    last_container == container
                        && last.record == child.record
                        && last.kind == child.kind
                        && !(known.is_some() && round.is_some() && known != round)
                });
        match out.last_mut() {
            Some(record) if same => record.push((container, child)),
            _ => {
                out.push(vec![(container, child)]);
                known = None;
            }
        }
        known = round.or(known);
    }
    out
}

pub(super) fn kind_of<'a>(record: &Members<'a>) -> &'a Kind {
    &record[0].1.kind
}

pub(super) fn is_task_result(kind: &Kind) -> bool {
    matches!(kind, Kind::Prompt { task_results } if !task_results.is_empty())
}

fn round_of<'a>(record: &Members<'a>) -> Option<&'a str> {
    record.iter().find_map(|(_, child)| child.round.as_deref())
}

/// The scope's rounds, each as the indices of the `records` it holds, in
/// order. A round begins at each prompt that is no delivered task result
/// (records before the first lead). Between prompts, records group by the
/// provider turn they name, in the order the turns first appear: a turn's
/// late item joins its turn, however many records of another came between.
/// A record that names none stays with the record before it.
///
/// A scope is one agent's: on a Codex card one child thread's, whose turn ids
/// are unique, so the turn id alone keys its `[thread, turn]`.
pub(super) fn turns(records: &[Members<'_>]) -> Vec<Vec<usize>> {
    // Each round's records, and whether a provider turn has claimed it.
    let mut rounds: Vec<(Vec<usize>, bool)> = Vec::new();
    // The current prompt's rounds by provider turn, and the round the last
    // record went to.
    let mut by_turn: HashMap<&str, usize> = HashMap::new();
    let mut current: Option<usize> = None;
    for (at, record) in records.iter().enumerate() {
        let kind = kind_of(record);
        if at > 0 && matches!(kind, Kind::Prompt { .. }) && !is_task_result(kind) {
            by_turn.clear();
            current = None;
        }
        let here = round_of(record);
        let round = match (here, current) {
            (_, None) => None,
            (None, current) => current,
            (Some(turn), Some(current)) => match by_turn.get(turn) {
                Some(&round) => Some(round),
                // A round no turn has claimed yet (a prompt's, or the
                // leading records') is the one its first turn opens.
                None => (!rounds[current].1).then_some(current),
            },
        };
        let round = round.unwrap_or_else(|| {
            rounds.push((Vec::new(), false));
            rounds.len() - 1
        });
        if let Some(turn) = here {
            by_turn.entry(turn).or_insert(round);
            rounds[round].1 = true;
        }
        rounds[round].0.push(at);
        current = Some(round);
    }
    rounds.into_iter().map(|(records, _)| records).collect()
}
