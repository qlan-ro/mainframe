//! How long a turn took, from its provider turns' timings or its stream times.

use mainframe_types::transcript_presentation::PresentationTiming;

use super::super::turn_facts::{Contribution, Unit};

/// Its provider turns' timings when each has one, else its stream times.
pub(super) fn duration(
    units: &[&Unit],
    assistant: &[(usize, &Contribution)],
    now_ms: u64,
) -> Option<u64> {
    let mut groups: Vec<((&str, &str), Vec<&Unit>)> = Vec::new();
    for unit in units {
        let Some(p) = &unit.presentation else {
            continue;
        };
        let key = (p.provider.as_str(), p.turn_id.as_str());
        match groups.iter_mut().find(|(k, _)| *k == key) {
            Some((_, group)) => group.push(unit),
            None => groups.push((key, vec![unit])),
        }
    }
    let timed: Option<Vec<u64>> = groups
        .iter()
        .map(|(_, group)| verified(group, now_ms).and_then(|t| elapsed(&t, now_ms)))
        .collect();
    match timed {
        Some(durations) if !durations.is_empty() => Some(durations.iter().sum()),
        _ => {
            let streamed: Vec<u64> = assistant.iter().filter_map(|(_, c)| c.stream_ms).collect();
            (!streamed.is_empty()).then(|| streamed.iter().sum())
        }
    }
}

const MAX_SAFE: u64 = (1 << 53) - 1;

/// The timing a provider turn's parts agree on, or none if any is out of
/// range or they disagree.
fn verified(units: &[&Unit], now_ms: u64) -> Option<PresentationTiming> {
    let mut timing = PresentationTiming::default();
    let mut any = false;
    for unit in units {
        let Some(supplied) = unit.presentation.as_ref().and_then(|p| p.timing.as_ref()) else {
            continue;
        };
        for (slot, value, bounded) in [
            (&mut timing.started_at_ms, supplied.started_at_ms, true),
            (&mut timing.completed_at_ms, supplied.completed_at_ms, true),
            (&mut timing.duration_ms, supplied.duration_ms, false),
        ] {
            let Some(value) = value else { continue };
            if value > MAX_SAFE || (bounded && value > now_ms) || slot.is_some_and(|v| v != value) {
                return None;
            }
            *slot = Some(value);
            any = true;
        }
    }
    let codex = units.iter().all(|u| {
        u.presentation
            .as_ref()
            .is_some_and(|p| p.provider == "codex")
    });
    (any && consistent(&timing, codex)).then_some(timing)
}

fn consistent(timing: &PresentationTiming, codex: bool) -> bool {
    let (Some(start), Some(end)) = (timing.started_at_ms, timing.completed_at_ms) else {
        return true;
    };
    if end < start {
        return false;
    }
    match timing.duration_ms {
        None => true,
        Some(d) if d == end - start => true,
        // Codex endpoints have whole-second precision; durationMs keeps sub-second.
        Some(d) => codex && start % 1000 == 0 && end % 1000 == 0 && d.abs_diff(end - start) < 1000,
    }
}

fn elapsed(timing: &PresentationTiming, now_ms: u64) -> Option<u64> {
    if let Some(duration) = timing.duration_ms {
        return Some(duration);
    }
    let start = timing.started_at_ms.filter(|&start| start <= now_ms)?;
    Some(timing.completed_at_ms? - start)
}
