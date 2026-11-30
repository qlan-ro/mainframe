//! A row's state as the hub stamps it (#467). The hub supplies the values (it
//! knows the run state and the open gates); this module applies them the same
//! way on every row path: a snapshot, a page, a reconnect's `turn_update`s.

use mainframe_types::acp::extensions::{TurnEnd, TurnRow, TurnRowState};

/// What the hub knows of the transcript's turns when it sends rows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RowStamp {
    /// The transcript's last turn: the only one that can be running or need
    /// the user.
    pub last_turn: Option<String>,
    /// That turn's state.
    pub state: TurnRowState,
    /// How recent earlier turns ended, where the hub saw it.
    pub ends: Vec<(String, TurnEnd)>,
}

impl RowStamp {
    /// A stamp that knows no turn: every row ended.
    pub fn unknown() -> Self {
        Self {
            last_turn: None,
            state: TurnRowState::ended(),
            ends: Vec::new(),
        }
    }

    /// `turn`'s state: the last turn's, or ended (with its end, if seen).
    pub fn state_of(&self, turn: &str) -> TurnRowState {
        if self.last_turn.as_deref() == Some(turn) {
            return self.state.clone();
        }
        TurnRowState {
            end: self
                .ends
                .iter()
                .rev()
                .find(|(of, _)| of == turn)
                .map(|(_, end)| *end),
            ..TurnRowState::ended()
        }
    }
}

/// Stamp every row's state from `stamp`.
pub fn stamp(rows: &mut [TurnRow], stamp: &RowStamp) {
    for row in rows {
        row.state = stamp.state_of(&row.turn_id);
    }
}
