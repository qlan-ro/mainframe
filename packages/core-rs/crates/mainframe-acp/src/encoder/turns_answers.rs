//! Which prose of a turn is its answer (`TurnRole::Answer`).

use mainframe_types::acp::extensions::TurnRole;

use super::{Fact, Steps};

/// Each part's answer: its last run of prose once it has ended, the prose
/// after its last step while it is the transcript's open part, and the prose
/// after the last step before each call that asks the user.
pub(super) fn mark_answers(
    parts: &[Steps],
    facts: &[Vec<Fact>],
    roles: &mut [Vec<(u32, TurnRole)>],
    last: bool,
) {
    let last_part = parts.len() - 1;
    for (number, steps) in parts.iter().enumerate() {
        let mut segments = steps.split(Option::is_none).peekable();
        while let Some(segment) = segments.next() {
            let open = segments.peek().is_some() || (last && number == last_part);
            let segment: Vec<(usize, usize)> = segment.iter().flatten().copied().collect();
            mark_run(&segment, facts, roles, open);
        }
    }
}

/// Mark a segment's answer: the prose after its last step when `open`, its
/// last run of prose otherwise.
fn mark_run(
    steps: &[(usize, usize)],
    facts: &[Vec<Fact>],
    roles: &mut [Vec<(u32, TurnRole)>],
    open: bool,
) {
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
    for &(c, i) in &steps[begin..end] {
        roles[c][i].1 = TurnRole::Answer;
    }
}
