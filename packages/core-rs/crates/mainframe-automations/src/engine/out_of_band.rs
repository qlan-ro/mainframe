//! Out-of-band settlement: the one path that settles a parked step outside
//! the walk. The agent settle path (`agent_settle`) and the deadline sweep
//! (`deadline`) both go through `Interpreter::commit_out_of_band`, so the
//! success and failure writes and the `RunUpdated` emit cannot drift apart.
//!
//! The commit only writes the leaf's outcome. Every policy decision (keepGoing,
//! a retry's next attempt, a concurrent branch's verdict, finalizing the run)
//! belongs to the next `advance`, which replays the failed entry the way the
//! walk that parked it would have judged it inline.
//!
//! A cancel or a competing settle can win between the caller's read and the
//! write. The waiting check runs inside the checkpoint transaction, and the
//! write changes nothing unless the entry is still `waiting`; a run that
//! cancel already finalized surfaces as `StoreError::TerminalRun`. Either way
//! the loser neither writes, emits nor advances.

use crate::error::StoreError;
use crate::store::{AutomationCheckpoint, RunRecord, RunStore};

use super::OutOfBandOutcome;
use super::advance::Interpreter;

/// Which stage of an out-of-band settle failed, so callers can tell a lost
/// write from a failed follow-up.
#[derive(Debug, thiserror::Error)]
pub(crate) enum SettleError {
    /// The checkpoint write itself failed.
    #[error("settle write failed")]
    Write(#[source] StoreError),
    /// The outcome was written but re-advancing the run failed.
    #[error("advance after settle failed")]
    Advance(#[source] StoreError),
}

impl Interpreter {
    /// Settles the parked `step_ref` with `outcome`, streams the transition
    /// and advances the run. A no-op when the run is gone or terminal, or the
    /// entry is no longer `waiting`.
    pub(crate) async fn settle_out_of_band(
        &self,
        run_id: &str,
        step_ref: &str,
        outcome: OutOfBandOutcome,
    ) -> Result<(), SettleError> {
        if self
            .commit_out_of_band(run_id, step_ref, outcome)
            .await
            .map_err(SettleError::Write)?
        {
            self.advance(run_id).await.map_err(SettleError::Advance)?;
        }
        Ok(())
    }

    /// Writes `outcome` onto the parked entry and streams the transition.
    /// Returns whether it wrote; the caller owns the advance that follows.
    pub(crate) async fn commit_out_of_band(
        &self,
        run_id: &str,
        step_ref: &str,
        outcome: OutOfBandOutcome,
    ) -> Result<bool, StoreError> {
        let step_ref = step_ref.to_string();
        let masked = match &outcome {
            OutOfBandOutcome::Succeeded(outputs) => {
                self.deps.ports.masked_outputs(run_id, outputs).await
            }
            OutOfBandOutcome::Failed(_) => None,
        };
        let settled = patch_if_changed(&self.deps.store, run_id, move |cp| match outcome {
            OutOfBandOutcome::Succeeded(outputs) => {
                let settled = cp.succeed_waiting_step(&step_ref, Some(outputs));
                if settled && let Some(entry) = cp.steps.get_mut(&step_ref) {
                    entry.masked_outputs = masked;
                }
                settled
            }
            OutOfBandOutcome::Failed(error) => cp.fail_waiting_step(&step_ref, &error),
        })
        .await?;
        let Some(record) = settled else {
            return Ok(false);
        };
        self.emit(&record);
        Ok(true)
    }
}

/// Applies `transition` inside the checkpoint transaction and returns the
/// updated run only if the transition reports a change; a transition that
/// returns false writes nothing. `None` also means the run is gone or was
/// already terminal (cancel won).
pub(super) async fn patch_if_changed(
    store: &RunStore,
    run_id: &str,
    transition: impl FnOnce(&mut AutomationCheckpoint) -> bool + Send + 'static,
) -> Result<Option<RunRecord>, StoreError> {
    match store.patch_checkpoint_if(run_id, transition).await {
        Ok(record) => Ok(record),
        Err(StoreError::TerminalRun { .. } | StoreError::NotFound { .. }) => Ok(None),
        Err(err) => Err(err),
    }
}
