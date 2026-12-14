//! Whether a running turn waits on the user. A raised gate of the turn blocks
//! it (`requires_action`), one of background work does not, and the chat
//! layer's `ForegroundResumed` frees it (`running`). A Stop, the turn's end or
//! the session's exit settles its gates without freeing it, so such a turn
//! goes straight to `idle`.

use std::collections::HashMap;
use std::sync::Mutex;

use mainframe_types::sync::LockExt as _;

use super::super::facade_conn::StreamOp;
use super::FacadeHub;

#[derive(Default)]
pub(super) struct Foreground {
    turns: Mutex<HashMap<String, Turn>>,
}

struct Turn {
    started_at_ms: Option<i64>,
    blocked: bool,
}

impl Foreground {
    /// Record the turn as running. True when it is already blocked: a
    /// re-announced start must not report `running` over an open gate.
    fn start(&self, chat_id: &str, started_at_ms: Option<i64>) -> bool {
        let mut turns = self.turns.lock_recover();
        let turn = turns.entry(chat_id.to_string()).or_insert(Turn {
            started_at_ms,
            blocked: false,
        });
        turn.started_at_ms = started_at_ms;
        turn.blocked
    }

    /// The running turn's start, when `blocked` changes it.
    fn set_blocked(&self, chat_id: &str, blocked: bool) -> Option<Option<i64>> {
        let mut turns = self.turns.lock_recover();
        let turn = turns
            .get_mut(chat_id)
            .filter(|turn| turn.blocked != blocked)?;
        turn.blocked = blocked;
        Some(turn.started_at_ms)
    }
}

impl FacadeHub {
    pub(super) fn foreground_started(&self, chat_id: &str, started_at_ms: Option<i64>) {
        let op = if self.foreground.start(chat_id, started_at_ms) {
            StreamOp::Blocked { started_at_ms }
        } else {
            StreamOp::TurnStarted { started_at_ms }
        };
        self.apply_stream_op(chat_id, op);
    }

    pub(super) fn block_foreground(&self, chat_id: &str) {
        if let Some(started_at_ms) = self.foreground.set_blocked(chat_id, true) {
            self.apply_stream_op(chat_id, StreamOp::Blocked { started_at_ms });
        }
    }

    pub(super) fn resume_foreground(&self, chat_id: &str) {
        if let Some(started_at_ms) = self.foreground.set_blocked(chat_id, false) {
            self.apply_stream_op(chat_id, StreamOp::TurnStarted { started_at_ms });
        }
    }

    pub(super) fn end_foreground(&self, chat_id: &str) {
        self.foreground.turns.lock_recover().remove(chat_id);
    }
}
