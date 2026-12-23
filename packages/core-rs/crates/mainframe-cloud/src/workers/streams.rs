//! Connections the gateway holds open, which outlive the tickets that opened them.

use std::collections::HashMap;
use std::time::Duration;

use serde::Deserialize;
use tokio::time::Instant;

use super::tickets::Session;

/// Longer than the gateway waits between two questions about an open stream.
const IDLE: Duration = Duration::from_secs(60);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct StreamCheck {
    pub(super) stream: String,
    project_id: String,
    worker_id: String,
    workspace_id: String,
}

struct Open {
    /// Who opened it, and the grant as it was then.
    session: Session,
    /// The ticket that expires last. Releasing it ends the stream even once it has expired.
    latest: (Instant, String),
    asked: Instant,
}

impl Open {
    fn live(&self) -> bool {
        self.asked.elapsed() < IDLE
    }

    fn belongs(&self, input: &StreamCheck) -> bool {
        self.session.project == input.project_id
            && self.session.worker == input.worker_id
            && self.session.workspace == input.workspace_id
    }

    fn renew(&mut self, ticket: &str, deadline: Instant) {
        if deadline >= self.latest.0 {
            self.latest = (deadline, ticket.to_owned());
        }
    }
}

#[derive(Default)]
pub(super) struct Streams(HashMap<String, Open>);

impl Streams {
    pub(super) fn admit(&mut self, ticket: String, session: Session) {
        self.forget_idle();
        let now = Instant::now();
        if let Some(open) = self.0.get_mut(&session.stream) {
            open.asked = now;
            open.renew(&ticket, session.deadline);
            return;
        }
        let open = Open {
            latest: (session.deadline, ticket),
            asked: now,
            session,
        };
        self.0.insert(open.session.stream.clone(), open);
    }

    pub(super) fn hand_on(&mut self, ticket: &str, session: &Session) {
        if let Some(open) = self.0.get_mut(&session.stream) {
            open.renew(ticket, session.deadline);
        }
    }

    pub(super) fn ask(&mut self, input: &StreamCheck) -> Option<&Session> {
        let open = self.0.get_mut(&input.stream)?;
        if !open.live() || !open.belongs(input) {
            return None;
        }
        open.asked = Instant::now();
        Some(&open.session)
    }

    pub(super) fn latest(&self, ticket: &str) -> Option<&Session> {
        let mut open = self.0.values().filter(|open| open.live());
        open.find(|open| open.latest.1 == ticket)
            .map(|open| &open.session)
    }

    pub(super) fn open(&self) -> impl Iterator<Item = &Session> {
        self.0.values().map(|open| &open.session)
    }

    pub(super) fn contains(&self, stream: &str) -> bool {
        self.0.contains_key(stream)
    }

    pub(super) fn end(&mut self, stream: &str) {
        self.0.remove(stream);
    }

    pub(super) fn forget_idle(&mut self) {
        self.0.retain(|_, open| open.live());
    }
}
