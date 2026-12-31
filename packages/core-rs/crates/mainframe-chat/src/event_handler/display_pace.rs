//! When a chat's next display update may go out. An update folds and encodes
//! the whole open turn, so its cost grows with the turn: after a costly one the
//! chat rests, and whatever arrives meanwhile goes out together.

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use dashmap::DashMap;

/// Rest per unit of cost: updates take at most a fifth of one core.
const REST_PER_COST: u32 = 4;
/// Clients get frames every 100 ms, so a cheaper update never needs a rest.
const CHEAP: Duration = Duration::from_millis(5);
/// A history this short is always cheap, however busy the machine is.
const SHORT_HISTORY: usize = 200;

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
        self.rest_until = costly.then(|| now + cost * REST_PER_COST);
    }
}

#[derive(Default)]
pub(super) struct Lanes(DashMap<String, Arc<Mutex<Lane>>>);

impl Lanes {
    pub(super) fn of(&self, chat_id: &str) -> Arc<Mutex<Lane>> {
        if let Some(lane) = self.0.get(chat_id) {
            return Arc::clone(&lane);
        }
        Arc::clone(&self.0.entry(chat_id.to_string()).or_default())
    }

    /// Forget the chat's lane unless someone is using it: two lanes for one
    /// chat would let its updates overtake each other.
    pub(super) fn forget(&self, chat_id: &str) {
        self.0
            .remove_if(chat_id, |_, lane| Arc::strong_count(lane) == 1);
    }
}

#[cfg(test)]
#[path = "display_pace_tests.rs"]
mod tests;
