//! A sub-agent's records and rounds (`turns_scopes.rs`): where its items
//! split into records, and where each of its rounds begins.

use std::ops::Range;

use super::super::turn_facts::Kind;
use super::Members;

/// Whether two of a scope's items sit in different provider turns.
fn new_round(last: Option<&str>, next: Option<&str>) -> bool {
    last.is_some() && next.is_some() && last != next
}

/// A scope's items split into records: consecutive items of one record and
/// one kind (a skill's loaded text can share its record with prose).
pub(super) fn records<'a>(members: &Members<'a>) -> Vec<Members<'a>> {
    let mut out: Vec<Members<'a>> = Vec::new();
    for &(container, child) in members {
        let same =
            out.last()
                .and_then(|record| record.last())
                .is_some_and(|&(last_container, last)| {
                    last_container == container
                        && last.record == child.record
                        && last.kind == child.kind
                        && !new_round(last.round.as_deref(), child.round.as_deref())
                });
        match out.last_mut() {
            Some(record) if same => record.push((container, child)),
            _ => out.push(vec![(container, child)]),
        }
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

/// The scope's rounds as ranges of `records`: one begins at each prompt
/// that is no delivered task result and where the provider turn changes;
/// records before the first lead.
pub(super) fn turns(records: &[Members<'_>]) -> Vec<Range<usize>> {
    let mut starts = vec![0];
    let mut round: Option<&str> = None;
    for (at, record) in records.iter().enumerate() {
        let kind = kind_of(record);
        let prompt = matches!(kind, Kind::Prompt { .. }) && !is_task_result(kind);
        let here = round_of(record);
        if at > 0 && (prompt || new_round(round, here)) {
            starts.push(at);
        }
        // A prompt's round is the one its reply opens.
        round = if prompt { None } else { here.or(round) };
    }
    starts
        .iter()
        .enumerate()
        .map(|(index, &start)| start..starts.get(index + 1).copied().unwrap_or(records.len()))
        .filter(|turn| !turn.is_empty())
        .collect()
}
