//! When a chat's next display update may go out. An update folds and encodes
//! the whole open turn, so its cost grows with the turn: after a costly one the
//! chat rests, and whatever arrives meanwhile goes out together.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use dashmap::DashMap;

/// Rest per unit of cost: updates take at most a fifth of one core, until the
/// longest rest is reached.
const REST_PER_COST: u32 = 4;
/// No update keeps the next one waiting longer than this.
const LONGEST_REST: Duration = Duration::from_secs(1);
/// Clients get frames every 100 ms, so a cheaper update never needs a rest.
const CHEAP: Duration = Duration::from_millis(5);
/// Tests with a few messages expect each update at once, and on a busy machine
/// even theirs can take longer than [`CHEAP`].
pub(super) const SHORT_HISTORY: usize = 200;

/// One chat's place in line: held for the length of an update, so its updates
/// and events reach the surface in order while other chats go on.
#[derive(Default)]
pub(super) struct Lane {
    /// Something changed that no update has shown yet.
    pub(super) held: bool,
    /// A task is waiting to send what is held.
    pub(super) watched: bool,
    rest_until: Option<Instant>,
}

impl Lane {
    /// How long the chat still rests, `None` when an update may go out.
    pub(super) fn rest(&self, now: Instant) -> Option<Duration> {
        let left = self.rest_until?.saturating_duration_since(now);
        (!left.is_zero()).then_some(left)
    }

    /// An update over `messages` raw messages went out, after `cost`.
    pub(super) fn sent(&mut self, now: Instant, cost: Duration, messages: usize) {
        let costly = messages >= SHORT_HISTORY && cost >= CHEAP;
        let rest = (cost * REST_PER_COST).min(LONGEST_REST);
        self.rest_until = costly.then(|| now + rest);
    }
}

/// Every chat's lane, kept for the daemon's life. A lane is a few words, and a
/// second one for a chat would let its updates overtake each other.
#[derive(Default)]
pub(super) struct Lanes(DashMap<String, Arc<Mutex<Lane>>>);

impl Lanes {
    pub(super) fn of(&self, chat_id: &str) -> Arc<Mutex<Lane>> {
        if let Some(lane) = self.0.get(chat_id) {
            return Arc::clone(&lane);
        }
        Arc::clone(&self.0.entry(chat_id.to_string()).or_default())
    }
}

#[cfg(test)]
#[path = "display_pace_tests.rs"]
mod tests;
