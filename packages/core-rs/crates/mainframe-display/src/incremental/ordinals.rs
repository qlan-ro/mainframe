//! Ordinal bookkeeping once a call's groups have settled: groups below the
//! rewind point keep their ordinal (nothing about their presence changed),
//! and the newly folded tail gets numbered continuing from there. Moving the
//! settled containers into the snapshot list is `projector/park.rs`.

use super::group::Group;

/// Number every group from `from` onward, continuing the ordinal sequence
/// found by scanning backward from `from - 1` (bounded: the scan stops at
/// the first `Some`, which in the common case is immediate).
pub(crate) fn renumber_from(groups: &mut [Group], from: usize) {
    let mut next = groups[..from]
        .iter()
        .rev()
        .find_map(|g| g.ordinal)
        .map(|o| o + 1)
        .unwrap_or(0);
    for group in &mut groups[from..] {
        group.ordinal = group.display.is_present().then(|| {
            let ordinal = next;
            next += 1;
            ordinal
        });
    }
}

/// Total container count: one past the highest ordinal in use, or 0.
pub(crate) fn total_len(groups: &[Group]) -> usize {
    groups
        .iter()
        .rev()
        .find_map(|g| g.ordinal)
        .map(|o| o + 1)
        .unwrap_or(0)
}
