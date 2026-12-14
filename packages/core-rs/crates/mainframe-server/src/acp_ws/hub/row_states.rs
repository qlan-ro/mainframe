//! Turn row state (#467): the hub stamps each row it sends with whether the
//! turn is running, how it ended, and whether it needs the user; the encoder
//! stays pure. One entry per chat, fed by the chat-surface events every chat
//! raises (turn start and finish, gates) whether or not anyone is attached,
//! and by the revisions the hub encodes (the transcript's last turn).
//!
//! Every change runs under the chat's own lock, and so does sending the
//! `turn_update`s it makes ([`RowStates::change`] hands them to the caller's
//! `send` inside that lock): two changes can never reach any connection out
//! of order. Updates come from comparing the state before and after the
//! change, never from what was sent before, so nothing assumes a delivery.
//!
//! Only the transcript's last turn can be running, and it carries every open
//! gate, a background child's included, whichever turn started that child.
//! The last turn is known while the hub encodes the chat's revisions (someone
//! is attached, or a revision log records them); otherwise it is unknown
//! until the next revision or a resume snapshot names it.
//!
//! A run's end is recorded against the turn it ran in, read when it ends
//! from the chat's display (the live handle every revision carries, kept
//! whether or not the hub encodes): the run is the transcript's last turn
//! then, since a queued prompt starts no turn. Without a display the hub's
//! own last turn is used; with neither, the end stays unknown. An end is
//! never bound to a turn learned later.

use std::collections::{HashSet, VecDeque};
use std::sync::{Arc, Mutex};

use dashmap::DashMap;
use mainframe_acp::encoder::turns::last_turn_id;
use mainframe_acp::turn_rows::RowStamp;
use mainframe_display::DisplaySnapshot;
use mainframe_types::acp::extensions::{TurnEnd, TurnPhase, TurnRowState};
use mainframe_types::sync::LockExt as _;

/// Ends kept for earlier turns: enough for the turns a reconnect re-stamps.
const KEPT_ENDS: usize = 16;

#[derive(Debug, Default)]
pub(super) struct ChatRows {
    /// The transcript's last turn, as the hub's revisions name it.
    last_turn: Option<String>,
    /// Bumped whenever a revision or a wipe changes what `last_turn` can be,
    /// so a resume snapshot read before that never writes it back.
    generation: u64,
    running: bool,
    open_gates: HashSet<String>,
    /// How runs ended, newest last, with the turn each ended in. An end
    /// whose turn is unknown is not kept.
    ends: VecDeque<(String, TurnEnd)>,
}

impl ChatRows {
    fn end_of_last(&self) -> Option<TurnEnd> {
        let last = self.last_turn.as_deref()?;
        self.ends
            .iter()
            .rev()
            .find(|(of, _)| of == last)
            .map(|(_, end)| *end)
    }

    /// The chat's stamp now.
    fn stamp(&self) -> RowStamp {
        let needs_you = !self.open_gates.is_empty();
        let state = if self.running {
            TurnRowState {
                phase: TurnPhase::Running,
                end: None,
                needs_you,
            }
        } else {
            TurnRowState {
                phase: TurnPhase::Ended,
                end: self.end_of_last(),
                needs_you,
            }
        };
        RowStamp {
            last_turn: self.last_turn.clone(),
            state,
            ends: self.ends.iter().cloned().collect(),
        }
    }

    fn record_end(&mut self, turn: Option<String>, end: TurnEnd) {
        self.running = false;
        let Some(turn) = turn.or_else(|| self.last_turn.clone()) else {
            return;
        };
        self.ends.push_back((turn, end));
        while self.ends.len() > KEPT_ENDS {
            self.ends.pop_front();
        }
    }
}

/// The turns whose state differs between two stamps, with the new state:
/// the last turn before (closed when another took over) and after.
fn changes(before: &RowStamp, after: &RowStamp) -> TurnUpdates {
    let mut turns: Vec<&String> = Vec::new();
    for turn in [&before.last_turn, &after.last_turn].into_iter().flatten() {
        if !turns.contains(&turn) {
            turns.push(turn);
        }
    }
    turns
        .into_iter()
        .filter_map(|turn| {
            let now = after.state_of(turn);
            (before.state_of(turn) != now).then(|| (turn.clone(), now))
        })
        .collect()
}

pub(super) type TurnUpdates = Vec<(String, TurnRowState)>;

/// What a resume snapshot read, for [`RowStates::snapshot_stamp`].
pub(crate) struct SnapshotRows<'a> {
    /// [`RowStates::generation`], read before the snapshot.
    pub generation: u64,
    /// The snapshot's own last turn.
    pub last_turn: Option<String>,
    /// The gates the snapshot redelivers.
    pub open_gates: Vec<&'a str>,
    /// Whether the chat runs, read from the chat itself just before the
    /// stamp is made (outside the hub's lock: the chat raises its events
    /// while holding its own).
    pub running: bool,
}

/// Per-chat row state, and the updates each event makes; plus each chat's
/// live display handle, read when a run ends.
#[derive(Default)]
pub(super) struct RowStates {
    chats: DashMap<String, Arc<Mutex<ChatRows>>>,
    displays: DashMap<String, DisplaySnapshot>,
}

impl std::fmt::Debug for RowStates {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RowStates")
            .field("chats", &self.chats)
            .field("displays", &self.displays.len())
            .finish()
    }
}

impl RowStates {
    fn chat(&self, chat_id: &str) -> Arc<Mutex<ChatRows>> {
        Arc::clone(self.chats.entry(chat_id.to_string()).or_default().value())
    }

    /// Keep the display handle a revision carried: it is the projector's
    /// live list, so a later read sees the chat as it is then.
    pub(super) fn watch_display(&self, chat_id: &str, display: &DisplaySnapshot) {
        self.displays.insert(chat_id.to_string(), display.clone());
    }

    /// The chat's display is gone (released or ended).
    pub(super) fn unwatch_display(&self, chat_id: &str) {
        self.displays.remove(chat_id);
    }

    /// The transcript's last turn as the chat's display shows it now, read
    /// outside every hub lock (the chat raises its events after projecting,
    /// with the display unlocked). `None` without a display.
    pub(super) fn displayed_last_turn(&self, chat_id: &str) -> Option<String> {
        let display = self.displays.get(chat_id).map(|d| d.value().clone())?;
        display.read(last_turn_id)
    }

    /// Apply `change` and hand the updates it makes to `send`, both under the
    /// chat's lock. `send` may take a connection's session lock (never the
    /// other way round), and must not touch this chat's row state.
    pub(super) fn change(
        &self,
        chat_id: &str,
        change: impl FnOnce(&mut ChatRows),
        send: impl FnOnce(TurnUpdates),
    ) {
        let chat = self.chat(chat_id);
        let mut rows = chat.lock_recover();
        let before = rows.stamp();
        change(&mut rows);
        send(changes(&before, &rows.stamp()));
    }

    /// Apply `change` to a chat the hub already tracks, sending nothing.
    pub(super) fn quietly(&self, chat_id: &str, change: impl FnOnce(&mut ChatRows)) {
        if let Some(chat) = self.chats.get(chat_id).map(|chat| Arc::clone(chat.value())) {
            change(&mut chat.lock_recover());
        }
    }

    /// The chat's revision generation, read before a resume snapshot.
    pub(super) fn generation(&self, chat_id: &str) -> u64 {
        self.chats
            .get(chat_id)
            .map_or(0, |chat| chat.lock_recover().generation)
    }

    /// The stamp for a resume snapshot, from the chat's run state
    /// (`snapshot.running`) and the hub's gates and ends. Any change after
    /// this reaches the connection behind the snapshot, through its resume
    /// buffer, so a run event the hub has yet to handle corrects it there.
    ///
    /// `snapshot.last_turn` names the chat's last turn only if no revision or
    /// wipe came after the chat was at `snapshot.generation`, so a delayed
    /// resume never moves the chat's state backwards. Each gate the snapshot
    /// still holds open (`is_resolved` says no, checked under the chat's
    /// lock) is recorded, so its resolution clears it like any other.
    pub(super) fn snapshot_stamp(
        &self,
        chat_id: &str,
        snapshot: SnapshotRows<'_>,
        is_resolved: impl Fn(&str) -> bool,
    ) -> RowStamp {
        let chat = self.chat(chat_id);
        let mut rows = chat.lock_recover();
        if rows.generation == snapshot.generation
            && let Some(turn) = snapshot.last_turn
        {
            rows.last_turn = Some(turn);
        }
        let open = snapshot.open_gates.into_iter();
        for gate in open.filter(|gate| !is_resolved(gate)) {
            rows.gate_raised(gate);
        }
        let mut stamp = rows.stamp();
        if snapshot.running {
            stamp.state.phase = TurnPhase::Running;
            stamp.state.end = None;
        } else if stamp.state.phase == TurnPhase::Running {
            stamp.state.phase = TurnPhase::Ended;
            stamp.state.end = rows.end_of_last();
        }
        stamp
    }

    /// The stamp for rows of a page: the hub's last turn and its state.
    pub(super) fn current(&self, chat_id: &str) -> RowStamp {
        self.chats
            .get(chat_id)
            .map_or_else(RowStamp::unknown, |chat| chat.lock_recover().stamp())
    }

    pub(super) fn forget(&self, chat_id: &str) {
        self.chats.remove(chat_id);
        self.displays.remove(chat_id);
    }
}

/// The changes the hub's events make.
impl ChatRows {
    pub(super) fn turn_started(&mut self) {
        self.running = true;
    }

    /// A run ended in `turn` (`RowStates::displayed_last_turn`), or in the
    /// hub's last turn when that is unknown.
    pub(super) fn turn_finished(&mut self, turn: Option<String>, end: TurnEnd) {
        self.record_end(turn, end);
    }

    pub(super) fn gate_raised(&mut self, request_id: &str) {
        self.open_gates.insert(request_id.to_string());
    }

    pub(super) fn gate_resolved(&mut self, request_id: &str) {
        self.open_gates.remove(request_id);
    }

    /// The transcript's last turn after a revision the hub encoded.
    pub(super) fn revised(&mut self, turn: Option<String>) {
        let Some(turn) = turn else {
            return;
        };
        if self.last_turn.as_ref() != Some(&turn) {
            self.generation += 1;
        }
        self.last_turn = Some(turn);
    }

    /// The hub stopped encoding the chat's revisions: its last turn is
    /// unknown until the next one, or a snapshot, names it.
    pub(super) fn untracked(&mut self) {
        self.last_turn = None;
    }

    /// The transcript was wiped: its turns are gone.
    pub(super) fn cleared(&mut self) {
        self.last_turn = None;
        self.generation += 1;
        self.ends.clear();
    }
}

#[cfg(test)]
#[path = "row_states_tests.rs"]
mod tests;
