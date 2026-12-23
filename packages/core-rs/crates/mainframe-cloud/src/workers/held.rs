//! The tickets and open streams Cloud knows about, in memory.

use std::collections::{HashMap, HashSet};

use super::streams::Streams;
use super::tickets::Session;
use crate::access::Access;

const MAX_PER_WORKSPACE: usize = 32;

#[derive(Default)]
pub(super) struct Held {
    pub(super) tickets: HashMap<String, Session>,
    pub(super) streams: Streams,
}

impl Held {
    pub(super) fn find(&self, ticket: &str) -> Option<&Session> {
        self.tickets
            .get(ticket)
            .or_else(|| self.streams.latest(ticket))
    }

    /// An open stream takes a place even after its ticket is gone.
    pub(super) fn full(&self, access: &Access, workspace: &str) -> bool {
        let named: HashSet<_> = self.tickets.values().map(|s| &s.stream).collect();
        let open = self.streams.open().filter(|s| !named.contains(&s.stream));
        let taken: Vec<&Session> = self.tickets.values().chain(open).collect();
        taken.iter().filter(|s| s.workspace == workspace).count() >= MAX_PER_WORKSPACE
            || crate::limits::ticket_limit(
                access,
                crate::limits::WORKER_TICKETS_PER_PERSON,
                taken
                    .iter()
                    .map(|s| (s.user_id.as_str(), s.project.as_str())),
            )
    }
}
