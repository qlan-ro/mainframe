//! `AutomationsEngine::start()` — boot reconcile + trigger arming. Reconcile is
//! a replay resume: every live run re-attaches its durable agent watch, then
//! re-advances in the background (a `running` run finishes its tail, a
//! `waiting` run re-parks). The 30 s schedule sweep and the event-source
//! subscription come online without waiting for them.
//! Idempotent by a one-shot latch — a second call is a typed error, never a
//! double-armed sweep.

use mainframe_types::sync::LockExt as _;
use std::sync::atomic::Ordering;

use crate::error::StoreError;
use crate::triggers::spawn_event_loop;

use super::AutomationsEngine;

#[derive(Debug, thiserror::Error)]
pub enum StartError {
    /// `start()` was already called — arming twice would double-schedule.
    #[error("automations engine already started")]
    AlreadyStarted,
    /// The boot scan (`list_live_runs`) could not read the runs table.
    #[error(transparent)]
    Store(#[from] StoreError),
}

impl AutomationsEngine {
    /// Boot the engine: resume in-flight runs, then arm the triggers.
    /// Safe to call once. The daemon awaits this before it answers requests,
    /// so no run's remaining steps are awaited here.
    pub async fn start(&self) -> Result<(), StartError> {
        if self.started.swap(true, Ordering::SeqCst) {
            return Err(StartError::AlreadyStarted);
        }

        // Reconcile: re-attach every durable agent watch FIRST (so the
        // re-advance below sees the wait already registered and re-parks
        // instead of opening a second chat), then re-advance each run on its
        // own task, so one long step holds up neither boot nor another run.
        let live = self.runs.list_live_runs().await?;
        for run in &live {
            self.agent_verb.resume_run_watches(run);
        }
        for run in &live {
            self.interpreter.spawn_advance(&run.id);
        }

        // Arm the derived-state schedule sweep, the run due-sweep, and the
        // event-trigger loop. Their JoinHandles live in `tasks` so `stop()`
        // aborts them.
        let mut tasks = self.tasks.lock_recover();
        tasks.push(self.sweeper.clone().spawn(self.clock.clone()));
        tasks.push(self.interpreter.clone().spawn_due_sweep());
        if let Some(source) = &self.event_source {
            tasks.push(spawn_event_loop(self.router.clone(), source.clone()));
        }
        Ok(())
    }
}
