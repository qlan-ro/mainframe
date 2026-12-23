use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

/// Four missed polls. Clients document 20 seconds.
const ONLINE: Duration = Duration::from_secs(20);

/// When the source worker of each offer last asked for streams. Kept in memory: after a restart a
/// source is offline until its next poll.
#[derive(Default)]
pub(crate) struct Presence(Mutex<HashMap<String, Instant>>);

impl Presence {
    pub(crate) fn seen(&self, offer: &str) {
        let mut polls = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        polls.retain(|_, at| at.elapsed() < ONLINE);
        polls.insert(offer.to_owned(), Instant::now());
    }

    pub(crate) fn is_online(&self, offer: &str) -> bool {
        let polls = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        polls.get(offer).is_some_and(|at| at.elapsed() < ONLINE)
    }
}
