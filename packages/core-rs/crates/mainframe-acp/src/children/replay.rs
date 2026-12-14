//! A resume: the client discards what it held of the root's children, so the
//! projection starts over from the seeded transcript. With history, every
//! child the replay names is announced in it, without state, and gets its own
//! `replay_complete`; each one's current state follows the root's marker,
//! just before the root's current state.

use mainframe_types::acp::update::{ReplayComplete, SessionUpdate};

use super::ChildProjection;
use super::frame::{ScopedUpdate, View};
use crate::encoder::EncodedItem;

impl ChildProjection {
    /// Forget what this connection was told and learn the seeded transcript,
    /// so a later frame for a seeded item finds its session.
    pub fn reset(&mut self, containers: &[Vec<EncodedItem>]) {
        let reporting = self.reports_background();
        *self = Self::new(std::mem::take(&mut self.root));
        if reporting {
            self.report_background();
        }
        for item in containers.iter().flatten() {
            let seen = self.observe(&View::of_item(item));
            for (child, end) in seen.ends {
                self.apply_end(child, end, &mut Vec::new());
            }
        }
    }

    /// The replay starts: announcements carry no state until it finishes.
    pub fn begin_replay(&mut self) {
        self.replay = Some(Vec::new());
    }

    /// Replayed updates the client gets inside a root-scoped extension
    /// payload rather than one by one: their children are announced once the
    /// payload is out.
    pub fn note_replayed(&mut self, updates: &[SessionUpdate]) {
        for update in updates {
            let Some(view) = View::of_update(update) else {
                continue;
            };
            self.note_delivered(view.id);
            if let Some(&child) = self.items.get(view.id)
                && !self.replayed.contains(&child)
            {
                self.replayed.push(child);
            }
        }
    }

    /// The replay's last child frames: announcements still owed, then one
    /// `replay_complete` per child announced during the replay. Sent before
    /// the root's own marker.
    pub fn finish_replay(&mut self) -> Vec<ScopedUpdate> {
        let mut out = Vec::new();
        for child in std::mem::take(&mut self.replayed) {
            self.announce(child, &mut out);
        }
        for child in self.replay.take().unwrap_or_default() {
            let marker = SessionUpdate::ReplayComplete(ReplayComplete::default());
            out.push(ScopedUpdate::new(&self.children[child].id, marker));
        }
        self.resync = true;
        out
    }
}
