//! The runs that concern an assistant: what it was told before, and what it is still owed.

use mainframe_db::sql_types::{query_all, query_opt};

use super::RunRecord;
use super::run_store::RunStore;
use crate::error::StoreError;

impl RunStore {
    /// The run, if its automation reports to an assistant.
    pub(crate) async fn reporting_run(
        &self,
        run_id: &str,
    ) -> Result<Option<RunRecord>, StoreError> {
        let run_id = run_id.to_string();
        self.db
            .call(move |conn| {
                query_opt(
                    conn,
                    "SELECT r.* FROM automation_runs r JOIN automations a ON a.id = r.automation_id
                     WHERE r.id = ?1 AND a.reports_to IS NOT NULL",
                    [&run_id],
                )
            })
            .await
    }

    /// The newest run before `run_id` with the same steps whose answer was told in a chat.
    pub(crate) async fn last_told_run(
        &self,
        run_id: &str,
    ) -> Result<Option<RunRecord>, StoreError> {
        let run_id = run_id.to_string();
        self.db
            .call(move |conn| {
                query_opt(
                    conn,
                    "SELECT r.* FROM automation_runs this
                     JOIN automation_runs r ON r.automation_id = this.automation_id
                     JOIN automation_reports p ON p.run_id = r.id
                     WHERE this.id = ?1 AND r.status = 'succeeded'
                     AND p.chat_id IS NOT NULL
                     AND NOT EXISTS (SELECT 1 FROM delegated_tasks
                                     WHERE id = 'report_run_' || r.id AND delivery = 'dropped')
                     AND json_extract(r.checkpoint, '$.definition.steps')
                       = json_extract(this.checkpoint, '$.definition.steps')
                     ORDER BY r.finished_at DESC, r.rowid DESC LIMIT 1",
                    [&run_id],
                )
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
