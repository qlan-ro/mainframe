//! When a steer whose provider transcript could not be read is read again.
//! A failed read changes nothing the event loop reacts to, so the loop's tick
//! retries it once its delay runs out, doubling up to a ceiling.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use mainframe_types::sync::LockExt as _;
use tokio::time::Instant;

const FIRST_DELAY: Duration = Duration::from_secs(5);
const LONGEST_DELAY: Duration = Duration::from_secs(300);

struct Retry {
    target: String,
    at: Instant,
    delay: Duration,
}

/// Failed transcript reads by provider input id.
#[derive(Default)]
pub(crate) struct SteerBackoff {
    retries: Mutex<HashMap<String, Retry>>,
}

impl SteerBackoff {
    /// Whether `input_id`'s transcript may be read now.
    pub(crate) fn due(&self, input_id: &str) -> bool {
        self.retries
            .lock_recover()
            .get(input_id)
            .is_none_or(|retry| Instant::now() >= retry.at)
    }

    pub(crate) fn failed(&self, target: &str, input_id: &str) {
        let mut retries = self.retries.lock_recover();
        let delay = retries
            .get(input_id)
            .map_or(FIRST_DELAY, |retry| (retry.delay * 2).min(LONGEST_DELAY));
        retries.insert(
            input_id.to_string(),
            Retry {
                target: target.to_string(),
                at: Instant::now() + delay,
                delay,
            },
        );
    }

    pub(crate) fn forget(&self, input_id: &str) {
        self.retries.lock_recover().remove(input_id);
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.retries.lock_recover().is_empty()
    }

    /// `(target, input id)` for each read whose delay has run out.
    pub(crate) fn expired(&self) -> Vec<(String, String)> {
        let now = Instant::now();
        self.retries
            .lock_recover()
            .iter()
            .filter(|(_, retry)| now >= retry.at)
            .map(|(input_id, retry)| (retry.target.clone(), input_id.clone()))
            .collect()
    }
}
