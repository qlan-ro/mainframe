//! Per-chat live turn stamps (#467): the hub's half of
//! `encoder::turns::LiveTurns`. A revision re-encodes its changed containers
//! and re-sends only the others whose stamp moved, instead of every container
//! of each touched turn.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use dashmap::DashMap;
use mainframe_acp::encoder::EncodedItem;
use mainframe_acp::encoder::turns::LiveTurns;
use mainframe_display::DisplayDelta;
use mainframe_types::display::StreamingLeafKind;
use mainframe_types::sync::LockExt as _;

#[derive(Debug, Default)]
pub(super) struct LiveTurnsRegistry {
    /// Each behind its own lock: encoding a long turn holds it for a while,
    /// and the map's locks cover other chats too.
    turns: DashMap<String, Arc<Mutex<LiveTurns>>>,
    /// Per chat, the hub-wide sequence number of its last display revision:
    /// never reused, so a value read twice is unchanged exactly when no
    /// revision reached the hub in between (`FacadeHub::restamp_window`).
    revised: DashMap<String, u64>,
    sequence: AtomicU64,
}

impl LiveTurnsRegistry {
    /// A full revision: what every client now holds is `containers`.
    pub(super) fn seed(
        &self,
        chat_id: &str,
        delta: &DisplayDelta,
        containers: &[Vec<EncodedItem>],
    ) {
        let live = delta
            .snapshot
            .read(|messages| LiveTurns::seeded(messages, containers));
        self.keep(chat_id, live);
    }

    fn keep(&self, chat_id: &str, live: LiveTurns) {
        self.turns
            .insert(chat_id.to_string(), Arc::new(Mutex::new(live)));
    }

    fn live(&self, chat_id: &str) -> Option<Arc<Mutex<LiveTurns>>> {
        self.turns.get(chat_id).map(|live| Arc::clone(&live))
    }

    /// The containers an incremental `delta` sends. Unseeded (the first
    /// revision this hub encodes for the chat, or the first after `forget`),
    /// it seeds from `full` and sends the touched turns whole, since what the
    /// clients hold is unknown.
    pub(super) fn encode(
        &self,
        chat_id: &str,
        delta: &DisplayDelta,
        streaming: Option<StreamingLeafKind>,
        full: impl FnOnce() -> Vec<Vec<EncodedItem>>,
    ) -> Vec<(usize, Vec<EncodedItem>)> {
        let ordinals = delta.changes.iter().map(|(ordinal, _)| *ordinal);
        if let Some(live) = self.live(chat_id) {
            let mut live = live.lock_recover();
            return delta
                .snapshot
                .read(|messages| live.apply(messages, ordinals, streaming));
        }
        // `full` reads the snapshot itself, so it runs outside `read`.
        let containers = full();
        let live = delta
            .snapshot
            .read(|messages| LiveTurns::seeded(messages, &containers));
        let touched = live.touched(&containers, ordinals);
        self.keep(chat_id, live);
        touched
    }

    /// The transcript's last turn once `delta` is applied (`encode`/`seed`
    /// ran for it).
    pub(super) fn last_turn(&self, chat_id: &str, delta: &DisplayDelta) -> Option<String> {
        let live = self.live(chat_id)?;
        let live = live.lock_recover();
        delta.snapshot.read(|messages| live.last_turn_id(messages))
    }

    /// A display revision of `chat_id` reached the hub. Called before it is
    /// encoded or delivered.
    pub(super) fn note_revision(&self, chat_id: &str) {
        let at = self.sequence.fetch_add(1, Ordering::Relaxed) + 1;
        self.revised.insert(chat_id.to_string(), at);
    }

    /// The sequence number of the chat's last display revision, if any.
    pub(super) fn last_revision(&self, chat_id: &str) -> Option<u64> {
        self.revised.get(chat_id).map(|at| *at)
    }

    /// The chat ended: nothing of it is kept.
    pub(super) fn end(&self, chat_id: &str) {
        self.turns.remove(chat_id);
        self.revised.remove(chat_id);
    }

    /// The chat's revisions stop reaching the hub (no listener), or its
    /// display is gone: the next revision seeds afresh.
    pub(super) fn forget(&self, chat_id: &str) {
        self.turns.remove(chat_id);
    }
}
