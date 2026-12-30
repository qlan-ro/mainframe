//! Why a time on a schedule passed without a run. The sweep looks every 30 s,
//! so a gap between two looks means that the computer slept through it.

use crate::store::MissReason;

use super::sweep::SWEEP_INTERVAL;

#[derive(Debug, Clone, Copy, Default)]
pub(super) struct Watch {
    since: Option<i64>,
    /// The latest gap: when the last look before it was, and the first after.
    gap: Option<(i64, i64)>,
    last: i64,
}

impl Watch {
    /// Notes a look at `now` and says what is known by then.
    pub(super) fn tick(&mut self, now: i64) -> Self {
        let longest = 4 * SWEEP_INTERVAL.as_millis() as i64;
        if self.since.is_none() {
            self.since = Some(now);
        } else if now - self.last > longest {
            self.gap = Some((self.last, now));
        }
        self.last = now;
        *self
    }

    pub(super) fn reason(&self, due_at: i64) -> Option<MissReason> {
        if self.since.is_none_or(|since| due_at < since) {
            return Some(MissReason::Off);
        }
        self.gap
            .is_some_and(|(from, to)| (from..to).contains(&due_at))
            .then_some(MissReason::Asleep)
    }
}
