//! Serialized per-run advance loop and the restart-mid-action policy.
//! `advance()` is safe to call repeatedly (wake, boot reconcile, retry);
//! concurrent calls for one run serialize on a per-run lock so a step never
//! executes twice from a race.

use std::sync::Arc;

use crate::domain::{AutomationDefinition, RunActionStep, Step, find_step_by_id};
use crate::error::StoreError;
use crate::ports::{AutomationEvent, Clock, EventSink, to_run_summary};
use crate::store::{RunRecord, RunStore, RunTriggerContext, StepStatus, TerminalStatus};
use crate::tokens::build_name_index;

use super::run_locks::{RunLocks, cancel_requested};
use super::walk::{WalkCtx, walk_steps};
use super::{BoxFuture, RunAdvancer, RunFinalizedHook, VerbPorts, WalkResult};

const RESTART_MID_ACTION_ERROR: &str = "engine restarted mid-action; effect unknown";

/// Narrow view of the agent-wait registry — cancel only needs to purge
/// a run's registrations so a chat that finishes later cannot resurrect it.
pub trait AgentWaitRegistry: Send + Sync {
    fn clear_for_run(&self, run_id: &str);
}

/// Restart-mid-action policy hook: true only for run_action steps safe to
/// blindly re-invoke after an unknown-effect restart.
pub type IdempotencyHook = Arc<dyn Fn(&RunActionStep) -> bool + Send + Sync>;

pub struct InterpreterDeps {
    pub store: RunStore,
    pub ports: Arc<dyn VerbPorts>,
    pub events: Arc<dyn EventSink>,
    pub clock: Arc<dyn Clock>,
    /// Default (`None`): fail loudly. ask_agent is never restart-safe
    /// regardless of this hook.
    pub is_idempotent: Option<IdempotencyHook>,
    pub agent_waits: Option<Arc<dyn AgentWaitRegistry>>,
    /// Trigger chaining: observes terminal runs.
    pub on_finalized: Option<Arc<dyn RunFinalizedHook>>,
}

pub struct Interpreter {
    pub(crate) deps: InterpreterDeps,
    pub(crate) locks: RunLocks,
}

impl Interpreter {
    pub fn new(deps: InterpreterDeps) -> Self {
        Self {
            deps,
            locks: RunLocks::new(),
        }
    }

    pub(crate) async fn start_run(
        &self,
        automation_id: &str,
        definition: AutomationDefinition,
        trigger: RunTriggerContext,
        dedup_key: Option<String>,
    ) -> Result<RunRecord, StoreError> {
        let run = self
            .deps
            .store
            .create_run(automation_id, definition, trigger, dedup_key)
            .await?;
        self.emit(&run);
        Ok(run)
    }

    /// Serialized per-run entry point.
    pub async fn advance(&self, run_id: &str) -> Result<(), StoreError> {
        let lock = self.locks.lease(run_id);
        let _guard = lock.lock().await;
        let _advancing = self.locks.start_advancing(run_id).await;
        self.advance_inner(run_id).await
    }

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
            Ok((record, _cancelled_interactions)) => {
                if let Some(waits) = &self.deps.agent_waits {
                    waits.clear_for_run(run_id);
                }
                self.emit(&record);
                Ok(())
            }
            Err(StoreError::TerminalRun { .. }) => Ok(()),
            Err(err) => Err(err),
        }
    }

    pub(crate) async fn cancel_and_drain(&self, run_id: &str) -> Result<(), StoreError> {
        self.cancel_run(run_id).await?;
        let _idle = self.locks.lease(run_id).lock_owned().await;
        Ok(())
    }

    async fn advance_inner(&self, run_id: &str) -> Result<(), StoreError> {
        let Some(run) = self.deps.store.get_run(run_id).await? else {
            return Ok(());
        };
        if run.status.is_terminal() {
            return Ok(());
        }

        if let Some(fatal) = self.resolve_stale_running(&run).await? {
            return self
                .finalize_and_emit(run_id, TerminalStatus::Failed, Some(fatal))
                .await;
        }
        let Some(run) = self.deps.store.get_run(run_id).await? else {
            return Ok(());
        };

        let mut cancel_rx = self.locks.register_cancel(run_id);
        let walk_outcome = {
            let names = build_name_index(&run.checkpoint.definition);
            let ctx = WalkCtx {
                run_id: &run.id,
                names: &names,
                store: &self.deps.store,
                ports: self.deps.ports.as_ref(),
                clock: self.deps.clock.clone(),
                events: self.deps.events.as_ref(),
                hold: &self.locks.hold,
            };
            let walk = walk_steps(
                &run.checkpoint.definition.steps,
                run.checkpoint.clone(),
                &ctx,
            );
            tokio::pin!(walk);
            tokio::select! {
                res = &mut walk => Some(res),
                _ = cancel_requested(&mut cancel_rx) => None,
            }
        };
        self.locks.clear_cancel(run_id);

        let Some(walk_result) = walk_outcome else {
            // Aborted: cancel_run owns the finalize.
            return Ok(());
        };

        self.settle_walk(run_id, walk_result).await
    }

    async fn settle_walk(
        &self,
        run_id: &str,
        walk_result: Result<WalkResult, StoreError>,
    ) -> Result<(), StoreError> {
        match walk_result {
            Ok(result) => {
                // `cancel_run` can finalize while the walk is mid-flight;
                // re-check before trusting the walk's own verdict.
                if self.is_now_terminal(run_id).await? {
                    return Ok(());
                }
                match result {
                    WalkResult::Parked => {
                        self.emit_by_id(run_id).await?;
                        Ok(())
                    }
                    WalkResult::Failed { error } => {
                        self.finalize_and_emit(run_id, TerminalStatus::Failed, Some(error))
                            .await
                    }
                    // Validation rejects a break with no enclosing loop, so
                    // reaching the top means a definition slipped past it —
                    // finish the run rather than wedging it.
                    WalkResult::Done | WalkResult::Broke => {
                        self.finalize_and_emit(run_id, TerminalStatus::Succeeded, None)
                            .await
                    }
                }
            }
            Err(StoreError::TerminalRun { .. }) => Ok(()),
            Err(err) => {
                tracing::error!(run_id, error = %err, "automation advance crashed");
                if self.is_now_terminal(run_id).await? {
                    return Ok(());
                }
                self.finalize_and_emit(run_id, TerminalStatus::Failed, Some(err.to_string()))
                    .await
            }
        }
    }

    /// Restart-mid-action policy: a `running` entry found before this advance
    /// means a previous engine died mid-action. Idempotent run_action steps are
    /// left as-is (the walk re-executes them); everything else fails with
    /// "effect unknown", and without `keepGoing` the whole run fails right
    /// here. That includes a step inside a `retry`: the effect may already
    /// have happened, and another attempt would apply it twice.
    async fn resolve_stale_running(&self, run: &RunRecord) -> Result<Option<String>, StoreError> {
        for (step_ref, entry) in &run.checkpoint.steps {
            if entry.status != StepStatus::Running {
                continue;
            }
            let step = find_step_by_id(&run.checkpoint.definition.steps, &entry.step_id);
            if step.is_some_and(|s| self.is_restart_safe(s)) {
                continue;
            }
            let step_ref = step_ref.clone();
            self.deps
                .store
                .patch_checkpoint(&run.id, move |cp| {
                    cp.fail_step_entry(&step_ref, RESTART_MID_ACTION_ERROR);
                })
                .await?;
            if !step.is_some_and(Step::keep_going) {
                return Ok(Some(RESTART_MID_ACTION_ERROR.to_string()));
            }
        }
        Ok(None)
    }

    fn is_restart_safe(&self, step: &Step) -> bool {
        match step {
            Step::RunAction(action) => self
                .deps
                .is_idempotent
                .as_ref()
                .is_some_and(|hook| hook(action)),
            _ => false,
        }
    }

    pub(crate) async fn finalize_and_emit(
        &self,
        run_id: &str,
        status: TerminalStatus,
        error: Option<String>,
    ) -> Result<(), StoreError> {
        match self.deps.store.finalize(run_id, status, error).await {
            Ok((record, _)) => {
                self.emit(&record);
                if let Some(hook) = &self.deps.on_finalized {
                    hook.on_finalized(&record).await;
                }
                Ok(())
            }
            // Lost the race to cancel_run — its verdict stands.
            Err(StoreError::TerminalRun { .. }) => Ok(()),
            Err(err) => Err(err),
        }
    }

    async fn is_now_terminal(&self, run_id: &str) -> Result<bool, StoreError> {
        Ok(self
            .deps
            .store
            .get_run(run_id)
            .await?
            .is_none_or(|run| run.status.is_terminal()))
    }

    pub(super) fn emit(&self, run: &RunRecord) {
        self.deps.events.emit(AutomationEvent::RunUpdated {
            run: to_run_summary(run),
        });
    }

    async fn emit_by_id(&self, run_id: &str) -> Result<(), StoreError> {
        if let Some(run) = self.deps.store.get_run(run_id).await? {
            self.emit(&run);
        }
        Ok(())
    }
}

impl RunAdvancer for Interpreter {
    fn advance_run<'a>(&'a self, run_id: &'a str) -> BoxFuture<'a, Result<(), StoreError>> {
        Box::pin(self.advance(run_id))
    }

    fn settle_out_of_band<'a>(
        &'a self,
        run_id: &'a str,
        step_ref: &'a str,
        outcome: super::OutOfBandOutcome,
    ) -> BoxFuture<'a, Result<(), super::SettleError>> {
        Box::pin(self.settle_out_of_band(run_id, step_ref, outcome))
    }
}
