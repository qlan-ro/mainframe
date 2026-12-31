//! Run persistence: whole-checkpoint saves with status derivation,
//! terminal immutability, the dedup insert race, and boot's resumable scan.

use nanoid::nanoid;
use rusqlite::{Connection, params};

use crate::domain::AutomationDefinition;
use crate::error::StoreError;

use mainframe_db::sql_types::{query_all, query_opt};

use super::run_rows::{
    assert_not_terminal, assert_step_outputs_within_cap, finalize_corrupt_run, get_by_id,
    is_unique_violation, require,
};
use super::{
    AutomationCheckpoint, AutomationDb, RunRecord, RunTriggerContext, TerminalStatus,
    derive_run_status, epoch_ms_now,
};

#[derive(Clone)]
pub struct RunStore {
    pub(super) db: AutomationDb,
}

impl RunStore {
    pub(crate) async fn running_ids(&self) -> Result<Vec<String>, StoreError> {
        self.db
            .call(|conn| {
                let mut stmt =
                    conn.prepare("SELECT id FROM automation_runs WHERE status = 'running'")?;
                let ids = stmt.query_map([], |row| row.get(0))?;
                Ok(ids.collect::<Result<_, _>>()?)
            })
            .await
    }

    pub fn new(db: AutomationDb) -> Self {
        Self { db }
    }

    /// Freezes `definition` and `trigger` INSIDE the checkpoint.
    /// `dedup_key` is `None` for manual runs — SQLite treats every NULL as
    /// distinct in the unique index, so manual runs never collide, while a
    /// duplicate trigger fire loses the insert race (`DuplicateFire`).
    pub(crate) async fn create_run(
        &self,
        automation_id: &str,
        definition: AutomationDefinition,
        trigger: RunTriggerContext,
        dedup_key: Option<String>,
    ) -> Result<RunRecord, StoreError> {
        let automation_id = automation_id.to_string();
        self.db
            .call(move |conn| {
                let id = nanoid!();
                let checkpoint = AutomationCheckpoint::new(definition, trigger);
                let inserted = conn.execute(
                    "INSERT INTO automation_runs (id, automation_id, status, trigger_dedup_key, checkpoint, started_at)
                     SELECT ?1, ?2, 'running', ?3, ?4, ?5 WHERE NOT EXISTS (
                     SELECT 1 FROM retired_triggers WHERE automation_id=?2 AND trigger_dedup_key=?3)",
                    params![
                        id,
                        automation_id,
                        dedup_key,
                        serde_json::to_string(&checkpoint)?,
                        epoch_ms_now(),
                    ],
                );
                match inserted {
                    Ok(0) => Err(StoreError::DuplicateFire {automation_id,dedup_key:dedup_key.unwrap_or_default()}),
                    Ok(_) => require(conn, &id),
                    Err(err) if is_unique_violation(&err) => Err(StoreError::DuplicateFire {
                        automation_id,
                        dedup_key: dedup_key.unwrap_or_default(),
                    }),
                    Err(err) => Err(err.into()),
                }
            })
            .await
    }

    pub async fn get_run(&self, id: &str) -> Result<Option<RunRecord>, StoreError> {
        let id = id.to_string();
        self.db.call(move |conn| get_by_id(conn, &id)).await
    }

    pub async fn list_runs(
        &self,
        automation_id: &str,
        limit: u32,
    ) -> Result<Vec<RunRecord>, StoreError> {
        let automation_id = automation_id.to_string();
        self.db
            .call(move |conn| {
                // rowid tie-breaks started_at (ms ties on fast successive creates).
                query_all(
                    conn,
                    "SELECT * FROM automation_runs WHERE automation_id = ?1 ORDER BY started_at DESC, rowid DESC LIMIT ?2",
                    params![automation_id, limit],
                )
            })
            .await
    }

    /// The latest run that ended well or badly. One the person stopped tells them nothing.
    pub(crate) async fn latest_finished(
        &self,
        automation_id: &str,
    ) -> Result<Option<RunRecord>, StoreError> {
        let automation_id = automation_id.to_string();
        self.db
            .call(move |conn| {
                query_opt(
                    conn,
                    "SELECT * FROM automation_runs WHERE automation_id = ?1 AND status IN ('succeeded','failed')
                     ORDER BY finished_at DESC, rowid DESC LIMIT 1",
                    [automation_id],
                )
            })
            .await
    }

    /// Boot reconcile's entry point — every `running|waiting` run. One row
    /// with a corrupt checkpoint must not abort the scan for the rest: it is
    /// finalized `failed` in place and excluded.
    pub(crate) async fn list_live_runs(&self) -> Result<Vec<RunRecord>, StoreError> {
        self.db
            .call(|conn| {
                let mut stmt = conn.prepare(
                    "SELECT id FROM automation_runs WHERE status IN ('running','waiting')",
                )?;
                let ids: Vec<String> = stmt
                    .query_map([], |row| row.get(0))?
                    .collect::<Result<_, _>>()?;
                drop(stmt);
                let mut runs = Vec::with_capacity(ids.len());
                for run_id in ids {
                    match get_by_id(conn, &run_id) {
                        Ok(run) => runs.extend(run),
                        Err(err @ StoreError::Corrupt { .. }) => {
                            tracing::error!(
                                run_id,
                                error = %err,
                                "automation run has a corrupt checkpoint; finalizing failed"
                            );
                            finalize_corrupt_run(conn, &run_id)?;
                        }
                        Err(err) => return Err(err),
                    }
                }
                Ok(runs)
            })
            .await
    }

    /// Whole-checkpoint write (the engine single-flights per run). Refuses a
    /// terminal run, enforces the 4 MB per-step outputs cap, and derives
    /// the run-level status from the new checkpoint.
    #[cfg(test)]
    pub(crate) async fn save_checkpoint(
        &self,
        run_id: &str,
        checkpoint: AutomationCheckpoint,
    ) -> Result<RunRecord, StoreError> {
        let run_id = run_id.to_string();
        self.db
            .call(move |conn| {
                let tx = conn.transaction()?;
                assert_not_terminal(&tx, &run_id)?;
                assert_step_outputs_within_cap(&checkpoint)?;
                let status = derive_run_status(&checkpoint);
                tx.execute(
                    "UPDATE automation_runs SET checkpoint = ?2, status = ?3 WHERE id = ?1",
                    params![run_id, serde_json::to_string(&checkpoint)?, status.as_str()],
                )?;
                tx.commit()?;
                require(conn, &run_id)
            })
            .await
    }

    /// One-transaction read-modify-write (Node `patchCheckpoint`): the walk's commit funnel. Same
    /// terminal-run guard, output cap, and status derivation as `save_checkpoint`, but the read and
    /// the write share a transaction so a concurrent interaction resolve can never be clobbered by
    /// a stale in-memory copy.
    pub(crate) async fn patch_checkpoint(
        &self,
        run_id: &str,
        mutate: impl FnOnce(&mut AutomationCheckpoint) + Send + 'static,
    ) -> Result<RunRecord, StoreError> {
        let run_id = run_id.to_string();
        self.db
            .call(move |conn| {
                patch_in_transaction(conn, &run_id, |cp| {
                    mutate(cp);
                    true
                })?;
                require(conn, &run_id)
            })
            .await
    }

    /// `patch_checkpoint` for a guarded transition: `mutate` reports whether
    /// it changed anything, and when it returns false the transaction rolls
    /// back without an UPDATE and this returns `None`.
    pub(crate) async fn patch_checkpoint_if(
        &self,
        run_id: &str,
        mutate: impl FnOnce(&mut AutomationCheckpoint) -> bool + Send + 'static,
    ) -> Result<Option<RunRecord>, StoreError> {
        let run_id = run_id.to_string();
        self.db
            .call(move |conn| {
                if !patch_in_transaction(conn, &run_id, mutate)? {
                    return Ok(None);
                }
                require(conn, &run_id).map(Some)
            })
            .await
    }

    /// Folds `error` into the checkpoint, clears `wakeAt`, stamps
    /// `finished_at`, and cancels the run's pending interactions — all in ONE
    /// transaction. Returns the cancelled interaction ids so the engine
    /// can emit their events. Refuses to re-finalize a terminal run.
    pub async fn finalize(
        &self,
        run_id: &str,
        status: TerminalStatus,
        error: Option<String>,
    ) -> Result<(RunRecord, Vec<String>), StoreError> {
        let run_id = run_id.to_string();
        self.db
            .call(move |conn| {
                let now = epoch_ms_now();
                let tx = conn.transaction()?;
                let mut checkpoint = assert_not_terminal(&tx, &run_id)?.checkpoint;
                checkpoint.wake_at = None;
                checkpoint.drop_secrets();
                if error.is_some() {
                    checkpoint.error = error;
                }
                tx.execute(
                    "UPDATE automation_runs SET checkpoint = ?2, status = ?3, finished_at = ?4 WHERE id = ?1",
                    params![
                        run_id,
                        serde_json::to_string(&checkpoint)?,
                        status.run_status().as_str(),
                        now,
                    ],
                )?;
                let cancelled = super::run_rows::cancel_pending_interactions(&tx, &run_id, now)?;
                tx.commit()?;
                Ok((require(conn, &run_id)?, cancelled))
            })
            .await
    }
}

/// The shared read-modify-write: reads the live checkpoint under the terminal-run
/// guard, applies `mutate`, and commits the checkpoint with its derived
/// status only when `mutate` returns true. Returns whether it wrote.
fn patch_in_transaction(
    conn: &mut Connection,
    run_id: &str,
    mutate: impl FnOnce(&mut AutomationCheckpoint) -> bool,
) -> Result<bool, StoreError> {
    let tx = conn.transaction()?;
    let mut checkpoint = assert_not_terminal(&tx, run_id)?.checkpoint;
    if !mutate(&mut checkpoint) {
        // Dropping the transaction rolls it back: nothing was written.
        return Ok(false);
    }
    assert_step_outputs_within_cap(&checkpoint)?;
    let status = derive_run_status(&checkpoint);
    tx.execute(
        "UPDATE automation_runs SET checkpoint = ?2, status = ?3 WHERE id = ?1",
        params![run_id, serde_json::to_string(&checkpoint)?, status.as_str()],
    )?;
    tx.commit()?;
    Ok(true)
}
