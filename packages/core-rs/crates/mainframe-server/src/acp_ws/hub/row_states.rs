//! Turn row state (#467): the hub stamps each row it sends with whether the
//! turn is running, how it ended, and whether it needs the user; the encoder
//! stays pure. One entry per chat, fed by the chat-surface events every chat
//! raises (turn start and finish, gates, revisions), whether or not anyone is
//! attached, so a client that attaches later gets a true stamp.
//!
//! Only the transcript's last turn can be running or hold a gate. A
//! `turn_update` goes out when that turn's state changes, or when a new turn
//! takes over while the one before still showed running.

use std::collections::HashSet;

use dashmap::DashMap;
use mainframe_acp::turn_rows::RowStamp;
use mainframe_types::acp::extensions::{TurnEnd, TurnPhase, TurnRowState};

#[derive(Debug, Default)]
struct ChatRows {
    last_turn: Option<String>,
    running: bool,
    /// How the most recent finished turn ended, and which turn that was.
    end: Option<(String, TurnEnd)>,
    open_gates: HashSet<String>,
    /// The last state sent for a turn, to send only changes.
    sent: Option<(String, TurnRowState)>,
}

impl ChatRows {
    /// `turn`'s state, if the hub knows it: running, or ended as observed.
    fn state_of(&self, turn: &str) -> Option<TurnRowState> {
        let needs_you = !self.open_gates.is_empty();
        if self.running {
            return Some(TurnRowState {
                phase: TurnPhase::Running,
                end: None,
                needs_you,
            });
        }
        let end = self.end.as_ref().filter(|(of, _)| of == turn)?;
        Some(TurnRowState {
            phase: TurnPhase::Ended,
            end: Some(end.1),
            needs_you,
        })
    }

    /// The updates that bring the clients to the current state.
    fn settle(&mut self) -> Vec<(String, TurnRowState)> {
        let mut out = Vec::new();
        let Some(turn) = self.last_turn.clone() else {
            return out;
        };
        if let Some((previous, shown)) = self.sent.take_if(|(previous, _)| *previous != turn)
            && shown.phase == TurnPhase::Running
        {
            let end = self
                .end
                .as_ref()
                .filter(|(of, _)| *of == previous)
                .map(|(_, end)| *end);
            out.push((
                previous,
                TurnRowState {
                    end,
                    ..TurnRowState::ended()
                },
            ));
        }
        if let Some(state) = self.state_of(&turn)
            && self.sent.as_ref() != Some(&(turn.clone(), state.clone()))
        {
            self.sent = Some((turn.clone(), state.clone()));
            out.push((turn, state));
        }
        out
    }
}

/// Per-chat row state, and the updates each event makes.
#[derive(Debug, Default)]
pub(super) struct RowStates(DashMap<String, ChatRows>);

pub(super) type TurnUpdates = Vec<(String, TurnRowState)>;

impl RowStates {
    fn with(&self, chat_id: &str, change: impl FnOnce(&mut ChatRows)) -> TurnUpdates {
        let mut rows = self.0.entry(chat_id.to_string()).or_default();
        change(&mut rows);
        rows.settle()
    }

    pub(super) fn turn_started(&self, chat_id: &str) -> TurnUpdates {
        self.with(chat_id, |rows| rows.running = true)
    }

    pub(super) fn turn_finished(&self, chat_id: &str, end: TurnEnd) -> TurnUpdates {
        self.with(chat_id, |rows| {
            rows.running = false;
            rows.end = rows.last_turn.clone().map(|turn| (turn, end));
        })
    }

    pub(super) fn gate_raised(&self, chat_id: &str, request_id: &str) -> TurnUpdates {
        self.with(chat_id, |rows| {
            rows.open_gates.insert(request_id.to_string());
        })
    }

    pub(super) fn gate_resolved(&self, chat_id: &str, request_id: &str) -> TurnUpdates {
        self.with(chat_id, |rows| {
            rows.open_gates.remove(request_id);
        })
    }

    /// The transcript's last turn after a revision.
    pub(super) fn last_turn(&self, chat_id: &str, turn: Option<String>) -> TurnUpdates {
        self.with(chat_id, |rows| rows.last_turn = turn)
    }

    /// The stamp for rows sent now, whose last turn is `last_turn`.
    /// `running` and `gate_open` are what the snapshot itself read; either
    /// source saying so is enough. Records `last_turn` as the chat's, so the
    /// updates that follow name the turn the client holds.
    pub(super) fn stamp(
        &self,
        chat_id: &str,
        last_turn: Option<String>,
        running: bool,
        gate_open: bool,
    ) -> RowStamp {
        let mut rows = self.0.entry(chat_id.to_string()).or_default();
        if last_turn.is_some() && rows.last_turn != last_turn {
            rows.last_turn.clone_from(&last_turn);
            rows.sent = None;
        }
        let needs_you = gate_open || !rows.open_gates.is_empty();
        let state = if running || rows.running {
            TurnRowState {
                phase: TurnPhase::Running,
                end: None,
                needs_you,
            }
        } else {
            let end = last_turn.as_deref().and_then(|turn| {
                rows.end
                    .as_ref()
                    .filter(|(of, _)| of == turn)
                    .map(|(_, end)| *end)
            });
            TurnRowState {
                phase: TurnPhase::Ended,
                end,
                needs_you,
            }
        };
        RowStamp { last_turn, state }
    }

    /// The stamp for rows of a page: the last turn the hub saw and its state.
    pub(super) fn current(&self, chat_id: &str) -> RowStamp {
        let Some(rows) = self.0.get(chat_id) else {
            return RowStamp {
                last_turn: None,
                state: TurnRowState::ended(),
            };
        };
        let state = rows
            .last_turn
            .as_deref()
            .and_then(|turn| rows.state_of(turn));
        RowStamp {
            last_turn: rows.last_turn.clone(),
            state: state.unwrap_or_else(TurnRowState::ended),
        }
    }

    /// The transcript was wiped: its turns are gone.
    pub(super) fn cleared(&self, chat_id: &str) {
        if let Some(mut rows) = self.0.get_mut(chat_id) {
            rows.last_turn = None;
            rows.end = None;
            rows.sent = None;
        }
    }

    pub(super) fn forget(&self, chat_id: &str) {
        self.0.remove(chat_id);
    }
}

#[cfg(test)]
#[path = "row_states_tests.rs"]
mod tests;
