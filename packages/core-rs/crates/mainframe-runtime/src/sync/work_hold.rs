use std::time::Duration;

use tokio::sync::watch;
use tokio::time::Instant;

/// Keeps new work from starting for a moment. It ends by itself, so a caller that goes away can't leave it in place.
///
/// Whoever starts work registers it before looking here; whoever holds counts the work after. One of them sees the other.
pub struct WorkHold(watch::Sender<Option<Instant>>);

impl Default for WorkHold {
    fn default() -> Self {
        Self(watch::Sender::new(None))
    }
}

impl WorkHold {
    pub fn hold(&self, limit: Duration) {
        self.0.send_replace(Some(Instant::now() + limit));
    }

    pub fn release(&self) {
        self.0.send_replace(None);
    }

    pub fn is_held(&self) -> bool {
        self.0.borrow().is_some_and(|end| end > Instant::now())
    }

    /// Returns at once when nothing is held.
    pub async fn ended(&self) {
        let mut changes = self.0.subscribe();
        loop {
            let end = *changes.borrow_and_update();
            let Some(end) = end.filter(|end| *end > Instant::now()) else {
                return;
            };
            tokio::select! {
                () = tokio::time::sleep_until(end) => {}
                _ = changes.changed() => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(start_paused = true)]
    async fn waiting_work_starts_on_release_or_when_the_hold_runs_out() {
        for released in [true, false] {
            let hold = WorkHold::default();
            hold.ended().await;
            hold.hold(Duration::from_secs(30));
            assert!(hold.is_held());
            let started = Instant::now();
            tokio::join!(hold.ended(), async {
                tokio::time::advance(Duration::from_secs(5)).await;
                if released {
                    hold.release();
                }
            });
            let waited = if released { 5 } else { 30 };
            assert_eq!(started.elapsed().as_secs(), waited, "released: {released}");
            assert!(!hold.is_held());
        }
    }
}
