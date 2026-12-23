use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

/// Four missed polls. Clients document 20 seconds.
const ONLINE: Duration = Duration::from_secs(20);

/// Whether the source worker can send an accepted chat, or the kind of thing that holds it up. The
/// recipient reads it, so it never carries a name or other content of the chat.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Readiness {
    /// Nothing is prepared yet.
    #[default]
    Waiting,
    Ready,
    /// The chat's agent works.
    Busy,
    /// Something came up that the sender has not agreed to send.
    Review,
    /// A file that can't travel.
    Files,
    Size,
    /// The state of the repository or its remote.
    Git,
    Other,
}

/// When the source worker of each offer last asked for streams, and what it said. Kept in memory:
/// after a restart a source is offline until its next poll.
#[derive(Default)]
pub(crate) struct Presence(Mutex<HashMap<String, (Instant, Readiness)>>);

impl Presence {
    pub(crate) fn seen(&self, offer: &str, state: Readiness) {
        let mut polls = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        polls.retain(|_, (at, _)| at.elapsed() < ONLINE);
        polls.insert(offer.to_owned(), (Instant::now(), state));
    }

    /// What the source last said, unless it is offline.
    pub(crate) fn of(&self, offer: &str) -> Option<Readiness> {
        let polls = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (at, state) = polls.get(offer)?;
        (at.elapsed() < ONLINE).then_some(*state)
    }
}
