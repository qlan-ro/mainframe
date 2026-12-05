//! Turn bookkeeping for a replay session: which recorded events the next input
//! marker releases, and the delay they are timed from. Pure and synchronous, so
//! both the session and the spawned pump can take a turn under the state lock.

use std::collections::VecDeque;

use mainframe_adapter_api::AdapterError;

use crate::fixture::{RecordedEvent, ReplayState};
use crate::recorded_method::RecordedMethod;

pub(crate) struct SessionState {
    pub(crate) replay: ReplayState,
    pub(crate) last_delay: i64,
    /// A recorded turn is mid-replay: its batch carries an `onResult` the pump
    /// has not dispatched yet. Prompts that arrive in that window are queued.
    pub(crate) turn_in_flight: bool,
    /// Uuids of prompts the daemon queued behind the running turn, oldest first.
    pub(crate) queued: VecDeque<String>,
    /// Bumped by a kill. A pump replays only while the epoch it started under
    /// is current, so a killed session emits nothing more.
    pub(crate) epoch: u64,
}

/// Recorded events to replay, timed relative to `base`, taken under `epoch`.
#[derive(Debug)]
pub(crate) struct Turn {
    pub(crate) batch: Vec<RecordedEvent>,
    pub(crate) base: i64,
    pub(crate) epoch: u64,
}

impl SessionState {
    pub(crate) fn new(events: Vec<RecordedEvent>) -> Self {
        Self {
            replay: ReplayState::new(events),
            last_delay: 0,
            turn_in_flight: false,
            queued: VecDeque::new(),
            epoch: 0,
        }
    }

    /// The outputs up to the next input marker: what a spawn replays first.
    pub(crate) fn take_outputs(&mut self) -> Turn {
        let batch = self.replay.drain_outputs();
        self.turn_from(batch)
    }

    /// Consume the `expected` input marker and take the outputs it releases.
    /// An empty turn is a tolerated no-op; `Err` is a desync between the test's
    /// interaction order and the recording.
    pub(crate) fn take_interaction(
        &mut self,
        expected: RecordedMethod,
    ) -> Result<Turn, AdapterError> {
        // A permission answer past the end of the recording is a no-op, not a
        // desync: the real CLI drops a `control_response` whose request it has
        // already resolved, and recordings routinely stop at the last gate they
        // opened (the answer to it was never recorded). Failing the whole run on
        // one instead cost the v2.0.0 release a red e2e gate. Same tolerance the
        // in-recording duplicate below gets — plan-approval.0.ndjson carries two
        // identical `respondToPermission` markers because the daemon really does
        // forward an ExitPlanMode allow twice (permission_handler forwards, then
        // the plan-mode escalation forwards the same response again).
        if expected == RecordedMethod::RespondToPermission && self.replay.is_exhausted() {
            tracing::debug!("ignoring a respondToPermission past the end of the fixture");
            return Ok(self.empty_turn());
        }
        let mut batch = if expected == RecordedMethod::Interrupt {
            if !self.replay.peek_input(&RecordedMethod::Interrupt) {
                return Ok(self.empty_turn());
            }
            Vec::new()
        } else {
            self.replay.drain_optional_interrupts()
        };
        let marker = match self.replay.consume_input() {
            Some(marker) if marker.method == expected => marker,
            other => {
                return Err(AdapterError::Message(desync_message(
                    &expected,
                    other,
                    &self.replay,
                )));
            }
        };
        self.last_delay = marker.delay_ms;
        while self.replay.peek_input(&expected) {
            self.replay.consume_input();
        }
        batch.extend(self.replay.drain_outputs());
        Ok(self.turn_from(batch))
    }

    fn empty_turn(&self) -> Turn {
        Turn {
            batch: Vec::new(),
            base: self.last_delay,
            epoch: self.epoch,
        }
    }

    fn turn_from(&mut self, batch: Vec<RecordedEvent>) -> Turn {
        let base = self.last_delay;
        if let Some(last) = batch.last() {
            self.last_delay = last.delay_ms;
        }
        Turn {
            batch,
            base,
            epoch: self.epoch,
        }
    }
}

fn desync_message(
    expected: &RecordedMethod,
    marker: Option<RecordedEvent>,
    state: &ReplayState,
) -> String {
    let had = if let Some(marker) = marker {
        format!("'{}'", marker.method)
    } else if state.is_exhausted() {
        "nothing (fixture exhausted)".to_string()
    } else {
        let method = state
            .events
            .get(state.cursor)
            .map_or_else(|| "unknown".to_string(), |event| event.method.to_string());
        format!("an out-event ('{method}') — fixture is mid-turn")
    };
    format!(
        "mock-cli: expected an '{expected}' marker but the fixture had {had} — the test drives a different interaction order than was recorded. Re-record."
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_permission_answer_past_the_end_of_the_fixture_is_ignored() {
        let turn = SessionState::new(Vec::new())
            .take_interaction(RecordedMethod::RespondToPermission)
            .unwrap();

        assert!(turn.batch.is_empty());
    }

    #[test]
    fn a_message_past_the_end_of_the_fixture_still_reports_a_desync() {
        let error = SessionState::new(Vec::new())
            .take_interaction(RecordedMethod::SendMessage)
            .expect_err("an exhausted fixture must still fail a sendMessage");

        assert!(error.to_string().contains("fixture exhausted"), "{error}");
    }
}
