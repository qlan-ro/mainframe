use mainframe_branch_channel::{Kind, MAX_TRANSFER};
use tokio::time::{Duration, Instant};

/// Room for the encryption and acknowledgements around a transfer of the largest size.
const OVERHEAD: u64 = 1_000_000;
const BURST: f64 = 8.0 * 1024.0 * 1024.0;
const RATE: f64 = 2.0 * 1024.0 * 1024.0;

/// What one stream may carry, counting both directions.
pub(super) enum Meter {
    /// A hand-off ends when it exceeds the largest transfer.
    Total { left: u64 },
    /// A share has no end, so it slows down instead.
    Rate { left: f64, at: Instant },
}

impl Meter {
    pub(super) fn new(kind: Kind) -> Self {
        match kind {
            Kind::Handoff => Self::Total {
                left: MAX_TRANSFER + OVERHEAD,
            },
            Kind::Share => Self::Rate {
                left: BURST,
                at: Instant::now(),
            },
        }
    }

    /// How long to hold a message of `size` bytes back, or `None` when the stream must close.
    pub(super) fn admit(&mut self, size: usize, now: Instant) -> Option<Duration> {
        match self {
            Self::Total { left } => {
                *left = left.checked_sub(size as u64)?;
                Some(Duration::ZERO)
            }
            Self::Rate { left, at } => {
                let gained = now.duration_since(*at).as_secs_f64() * RATE;
                *left = (*left + gained).min(BURST) - size as f64;
                *at = now;
                Some(Duration::from_secs_f64((-*left).max(0.0) / RATE))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const MESSAGE: usize = 32 * 1024;

    #[test]
    fn a_share_may_burst_and_then_settles_at_its_rate() {
        let start = Instant::now();
        let mut now = start;
        let mut meter = Meter::new(Kind::Share);
        for _ in 0..256 {
            assert_eq!(meter.admit(MESSAGE, now), Some(Duration::ZERO));
        }
        for _ in 0..640 {
            now += meter.admit(MESSAGE, now).unwrap_or_default();
        }
        let elapsed = (now - start).as_secs_f64();
        assert!((9.9..=10.1).contains(&elapsed), "20 MiB took {elapsed} s");
    }

    #[test]
    fn a_hand_off_closes_just_above_the_largest_transfer() {
        let mut meter = Meter::new(Kind::Handoff);
        let mut carried = 0;
        while meter.admit(MESSAGE, Instant::now()).is_some() {
            carried += MESSAGE as u64;
        }
        assert!((MAX_TRANSFER..=MAX_TRANSFER + OVERHEAD).contains(&carried));
    }
}
