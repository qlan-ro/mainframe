//! Which prose of a turn is its answer (`TurnRole::Answer`).
//!
//! The desktop picks a part's answer by whether the turn runs: once it has
//! ended, the part's last run of prose; while it runs, the prose after its
//! last step. The encoder does not know whether a run is going on (the hub
//! does, and stamps it on each row's `state`), so a stamp's `role` is always
//! the ended rule's, the final one, and items whose role differs while the
//! turn runs also carry `liveRole`. Only a turn's last part can be running.
//! Before each call that asks the user, the answer is always the prose after
//! the last step before it.

use std::collections::BTreeMap;
use std::ops::Range;

use mainframe_types::acp::extensions::TurnRole;

use super::{Fact, Steps};

/// Where each item's role differs while its turn runs: `(container, item)`
/// → the role it has then.
pub(super) type LiveRoles = BTreeMap<(usize, usize), TurnRole>;

/// Mark each part's answer in `roles`, and return the live roles of its
/// last part.
pub(super) fn mark_answers(
    parts: &[Steps],
    facts: &[Vec<Fact>],
    roles: &mut [Vec<(u32, TurnRole)>],
) -> LiveRoles {
    let mut live = LiveRoles::new();
    let last_part = parts.len() - 1;
    for (number, steps) in parts.iter().enumerate() {
        let mut segments = steps.split(Option::is_none).peekable();
        while let Some(segment) = segments.next() {
            let asked = segments.peek().is_some();
            let segment: Vec<(usize, usize)> = segment.iter().flatten().copied().collect();
            let ended = answer(&segment, facts, asked);
            for &(c, i) in &segment[ended.clone()] {
                roles[c][i].1 = TurnRole::Answer;
            }
            if asked || number != last_part {
                continue;
            }
            let running = answer(&segment, facts, true);
            for (index, &position) in segment.iter().enumerate() {
                let (was, is) = (ended.contains(&index), running.contains(&index));
                if was != is {
                    let role = if is { TurnRole::Answer } else { TurnRole::Work };
                    live.insert(position, role);
                }
            }
        }
    }
    live
}

/// A segment's answer, as positions in it: the prose after its last step
/// when `open`, its last run of prose otherwise.
pub(super) fn answer(steps: &[(usize, usize)], facts: &[Vec<Fact>], open: bool) -> Range<usize> {
    let prose = |&(c, i): &(usize, usize)| facts[c][i] == Fact::Prose;
    let mut end = steps.len();
    if !open {
        while end > 0 && !prose(&steps[end - 1]) {
            end -= 1;
        }
    }
    let mut begin = end;
    while begin > 0 && prose(&steps[begin - 1]) {
        begin -= 1;
    }
    begin..end
}
