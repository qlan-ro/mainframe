//! [`FakePort`](crate::test_port::FakePort)'s task-result steers: how the
//! provider takes one, its receipt, and the provider's transcript.

use std::collections::{HashMap, HashSet};

use crate::errors::PortError;
use crate::ports::{SteerOutcome, SteerReceipt};

/// What the fake reports for a steer it accepts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum FakeSteer {
    /// As Codex: the provider answers with the input in hand.
    #[default]
    Consumed,
    /// As Claude: written, receipt to come.
    AwaitingReceipt,
    /// The write failed midway.
    Unconfirmed,
}

#[derive(Default)]
pub struct FakeSteering {
    /// How an accepted steer reaches the provider.
    pub outcome: FakeSteer,
    /// The input id each accepted steer went as.
    pub inputs: Vec<String>,
    /// The receipt each steered input reports; `Pending` when absent.
    pub receipts: HashMap<String, SteerReceipt>,
    /// Inputs the parent's provider transcript holds.
    pub transcript: HashSet<String>,
    /// Reading a provider transcript fails while set.
    pub transcript_fails: bool,
    /// Every transcript read's input id.
    pub reads: Vec<String>,
}

impl FakeSteering {
    pub(crate) fn accept(&mut self, input_id: &str) -> SteerOutcome {
        self.inputs.push(input_id.to_owned());
        match self.outcome {
            FakeSteer::Consumed => SteerOutcome::Consumed,
            FakeSteer::AwaitingReceipt => SteerOutcome::AwaitingReceipt,
            FakeSteer::Unconfirmed => SteerOutcome::Unconfirmed,
        }
    }

    /// A settled receipt is reported once, as the daemon's.
    pub(crate) fn receipt(&mut self, input_id: &str) -> SteerReceipt {
        match self.receipts.get(input_id).copied() {
            Some(SteerReceipt::Consumed) => {
                self.receipts
                    .insert(input_id.to_owned(), SteerReceipt::Lost);
                SteerReceipt::Consumed
            }
            Some(receipt) => receipt,
            None => SteerReceipt::Pending,
        }
    }

    pub(crate) fn received(&mut self, input_id: &str, body: &str) -> Result<bool, PortError> {
        self.reads.push(input_id.to_owned());
        if self.transcript_fails {
            return Err(PortError::Internal("transcript unreadable".into()));
        }
        Ok(self.transcript.contains(input_id)
            || self
                .transcript
                .iter()
                .any(|text| crate::matches_steer_text(input_id, body, text)))
    }
}
