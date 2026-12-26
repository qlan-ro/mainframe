//! The run half of the facade: manual starts, listing, and cancellation.
//! Split out of `service.rs` for the file-size cap; the methods stay inherent
//! so the route layer sees one engine surface.

use crate::error::StoreError;
use crate::ports::{RunSummary, to_run_summary};
use crate::store::{RunRecord, RunTriggerContext};

use super::{AutomationsEngine, EngineError};

/// The runs page every list route serves.
const RUNS_PAGE: u32 = 50;

impl AutomationsEngine {
    /// Keeps every run from taking its next step until [`release_work`](Self::release_work), or for `limit`.
    pub fn hold_work(&self, limit: std::time::Duration) {
        self.interpreter.locks.hold.hold(limit);
    }

    pub fn release_work(&self) {
        self.interpreter.locks.hold.release();
    }

    /// The runs a restart would interrupt. One waiting for a person, a time or its session's reply goes on afterwards.
    pub async fn working_runs(&self) -> Result<Vec<String>, StoreError> {
        let mut runs = self.runs.running_ids().await?;
        runs.extend(self.interpreter.locks.advancing());
        Ok(runs)
    }

    pub async fn delete(
        &self,
        id: &str,
        cleanup: impl AsyncFnOnce(Vec<String>) -> Result<(), EngineError>,
    ) -> Result<(), EngineError> {
        let saved = self.automations.get(id).await?;
        let saved = saved.ok_or_else(|| StoreError::NotFound {
            kind: "automation",
            id: id.into(),
        })?;
        let runs = self.automations.runs_for_deletion(id).await?;
        let count = runs.len();
        let mut ids = Vec::with_capacity(count);
        for (run_id, live) in runs {
            if live {
                self.interpreter.cancel_and_drain(&run_id).await?;
            }
            ids.push(run_id);
        }
        // Keep the run IDs available for retry until every chat has stopped.
        cleanup(ids.clone()).await?;
        if !self.automations.delete(id, ids).await? {
            return Err(EngineError::NewRun);
        }
        self.forget_step_tokens(&saved.definition).await;
        Ok(())
    }

    pub async fn run_manually(&self, id: &str) -> Result<RunRecord, EngineError> {
        let record = self.automations.get(id).await?.ok_or_else(|| {
            EngineError::Store(StoreError::NotFound {
                kind: "automation",
                id: id.to_string(),
            })
        })?;
        let run = self
            .interpreter
            .start_run(id, record.definition, RunTriggerContext::manual(), None)
            .await?;
        let interpreter = self.interpreter.clone();
        let run_id = run.id.clone();
        tokio::spawn(async move {
            if let Err(err) = interpreter.advance(&run_id).await {
                tracing::error!(run_id, error = %err, "advance failed");
            }
        });
        Ok(run)
    }

    /// Resolve every live run whose `wakeAt` has passed — agent deadlines fail,
    /// `wait` steps resume. `start()` arms this on a 30 s tick; it is public so
    /// a caller with its own clock (the conformance suite) can drive it
    /// deterministically instead of sleeping.
    pub async fn sweep_due(&self, now: i64) -> Result<(), EngineError> {
        self.interpreter.sweep_due(now).await?;
        Ok(())
    }

    pub async fn list_runs(&self, automation_id: &str) -> Result<Vec<RunSummary>, EngineError> {
        let runs = self.runs.list_runs(automation_id, RUNS_PAGE).await?;
        Ok(runs.iter().map(to_run_summary).collect())
    }

    pub async fn get_run(&self, run_id: &str) -> Result<Option<RunRecord>, EngineError> {
        Ok(self.runs.get_run(run_id).await?)
    }

    pub async fn cancel_run(&self, run_id: &str) -> Result<(), EngineError> {
        if self.runs.get_run(run_id).await?.is_none() {
            return Err(EngineError::Store(StoreError::NotFound {
                kind: "automation run",
                id: run_id.to_string(),
            }));
        }
        Ok(self.interpreter.cancel_run(run_id).await?)
    }
}
