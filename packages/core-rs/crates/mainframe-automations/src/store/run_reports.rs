//! The runs that concern an assistant: what it was told before, and what it is still owed.

use mainframe_db::sql_types::query_all;
use rusqlite::params;

use super::RunRecord;
use super::run_store::RunStore;
use crate::error::StoreError;

impl RunStore {
    /// The runs before `run_id` of an automation that reports to an assistant, newest first.
    pub(crate) async fn earlier_reporting_runs(
        &self,
        run_id: &str,
        limit: u32,
    ) -> Result<Option<Vec<RunRecord>>, StoreError> {
        let run_id = run_id.to_string();
        self.db
            .call(move |conn| {
                let sql = "SELECT EXISTS(SELECT 1 FROM automations a JOIN automation_runs r
                     ON r.automation_id = a.id WHERE r.id = ?1 AND a.reports_to IS NOT NULL)";
                if !conn.query_row(sql, [&run_id], |row| row.get::<_, bool>(0))? {
                    return Ok(None);
                }
                query_all(
                    conn,
                    "SELECT * FROM automation_runs WHERE id <> ?1 AND status = 'succeeded'
                     AND automation_id = (SELECT automation_id FROM automation_runs WHERE id = ?1)
                     ORDER BY finished_at DESC, rowid DESC LIMIT ?2",
                    params![run_id, limit],
                )
                .map(Some)
            })
            .await
    }

    /// The finished runs whose assistant was not told yet, oldest first.
    pub(crate) async fn unreported(&self) -> Result<Vec<RunRecord>, StoreError> {
        self.db
            .call(|conn| {
                query_all(
                    conn,
                    "SELECT r.* FROM automation_runs r JOIN automations a ON a.id = r.automation_id
                     WHERE a.reports_to IS NOT NULL AND r.status IN ('succeeded','failed')
                     AND NOT EXISTS (SELECT 1 FROM automation_reports p WHERE p.run_id = r.id)
                     ORDER BY r.finished_at, r.rowid",
                    [],
                )
            })
            .await
    }
}
