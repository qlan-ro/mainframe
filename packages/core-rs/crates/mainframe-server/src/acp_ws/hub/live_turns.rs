//! Per-chat live turn stamps (#467): the hub's half of
//! `encoder::turns::LiveTurns`. A revision re-encodes its changed containers
//! and re-sends only the others whose stamp moved, instead of every container
//! of each touched turn.

use dashmap::DashMap;
use mainframe_acp::encoder::EncodedItem;
use mainframe_acp::encoder::turns::LiveTurns;
use mainframe_display::DisplayDelta;
use mainframe_types::display::StreamingLeafKind;

#[derive(Debug, Default)]
pub(super) struct LiveTurnsRegistry(DashMap<String, LiveTurns>);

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
        self.0.insert(chat_id.to_string(), live);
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
        if let Some(mut live) = self.0.get_mut(chat_id) {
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
        self.0.insert(chat_id.to_string(), live);
        touched
    }

    /// The transcript's last turn once `delta` is applied (`encode`/`seed`
    /// ran for it).
    pub(super) fn last_turn(&self, chat_id: &str, delta: &DisplayDelta) -> Option<String> {
        let live = self.0.get(chat_id)?;
        delta
            .snapshot
            .read(|messages| live.last_turn_id(messages))
    }

    /// The chat's revisions stop reaching the hub (no listener), or its
    /// display is gone: the next revision seeds afresh.
    pub(super) fn forget(&self, chat_id: &str) {
        self.0.remove(chat_id);
    }
}
