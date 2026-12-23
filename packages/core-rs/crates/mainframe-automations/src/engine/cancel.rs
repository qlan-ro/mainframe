//! Cancelling a run, and what it takes from the agent verb to do so.

use crate::error::StoreError;
use crate::store::TerminalStatus;

use super::BoxFuture;
use super::advance::Interpreter;

/// What cancelling a run needs from the agent verb.
pub trait AgentWaitRegistry: Send + Sync {
    /// Drops the run's waits and stops their chats, so a chat that finishes
    /// later cannot resurrect the run.
    fn clear_for_run(&self, run_id: &str);
    /// Resolves once no chat start is in flight for the run.
    fn starts_settled<'a>(&'a self, run_id: &'a str) -> BoxFuture<'a, ()>;
}

impl Interpreter {
    /// Cancellation is authoritative: abort the in-flight walk, then
    /// finalize `cancelled` + cancel pending interactions in ONE store
    /// transaction (`RunStore::finalize`), then purge agent-wait
    /// registrations so a chat that finishes later finds nothing to wake.
    /// A run that is already terminal is a silent no-op.
    pub async fn cancel_run(&self, run_id: &str) -> Result<(), StoreError> {
        self.locks.request_cancel(run_id);
        match self
            .deps
            .store
            .finalize(run_id, TerminalStatus::Cancelled, None)
            .await
        {
            Ok((record, closed_forms)) => {
                if let Some(waits) = &self.deps.agent_waits {
                    waits.clear_for_run(run_id);
                }
                self.emit_finalized(&record, closed_forms);
                Ok(())
            }
            Err(StoreError::TerminalRun { .. }) => Ok(()),
            Err(err) => Err(err),
        }
    }

    /// Cancels, then waits until neither the walk nor a chat start is left
    /// running, so the caller can delete what the run created.
    pub(crate) async fn cancel_and_drain(&self, run_id: &str) -> Result<(), StoreError> {
        self.cancel_run(run_id).await?;
        let _idle = self.locks.lease(run_id).lock_owned().await;
        if let Some(waits) = &self.deps.agent_waits {
            waits.starts_settled(run_id).await;
        }
        Ok(())
    }
}
