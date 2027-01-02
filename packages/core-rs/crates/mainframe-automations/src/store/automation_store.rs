//! CRUD for the `automations` table. Definition validation (schema + token
//! scopes) is the service layer's job — this store persists and reads the
//! already-validated definition it is handed.

use mainframe_db::sql_types::{FromRow, SqlBool, query_all, query_opt};
use rusqlite::{Connection, Row, params};

use crate::domain::{AutomationCreateInput, AutomationScope};
use crate::error::StoreError;

use super::columns::{enum_column, json_column};
use super::{AutomationDb, AutomationRecord, MissReason, MissedRun, epoch_ms_now, parse_db_enum};

#[derive(Clone)]
pub struct AutomationStore {
    db: AutomationDb,
}

impl AutomationStore {
    pub fn new(db: AutomationDb) -> Self {
        Self { db }
    }

    #[cfg(test)]
    pub(crate) async fn create(
        &self,
        input: AutomationCreateInput,
    ) -> Result<AutomationRecord, StoreError> {
        self.insert(nanoid::nanoid!(), None, input).await
    }

    /// `reports_to` is the assistant that gets the results, by its `project_bots` id. An `id` that exists already is kept as it is.
    pub(crate) async fn insert(
        &self,
        id: String,
        reports_to: Option<String>,
        input: AutomationCreateInput,
    ) -> Result<AutomationRecord, StoreError> {
        self.db
            .call(move |conn| {
                let now = epoch_ms_now();
                conn.execute(
                    "INSERT OR IGNORE INTO automations (id, name, description, scope, project_id, enabled, definition, created_at, updated_at, reports_to)
                     VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, ?7, ?8)",
                    params![
                        id,
                        input.name,
                        input.description,
                        scope_to_db(input.scope),
                        input.project_id,
                        serde_json::to_string(&input.definition)?,
                        now,
                        reports_to,
                    ],
                )?;
                require(conn, &id)
            })
            .await
    }

    pub async fn get(&self, id: &str) -> Result<Option<AutomationRecord>, StoreError> {
        let id = id.to_string();
        self.db.call(move |conn| get_by_id(conn, &id)).await
    }

    /// The automation, if its triggers may fire: it is enabled and its project was not removed.
    pub(crate) async fn armed(&self, id: &str) -> Result<Option<AutomationRecord>, StoreError> {
        let id = id.to_string();
        self.db
            .call(move |conn| {
                query_opt(
                    conn,
                    "SELECT * FROM automations WHERE id = ?1 AND enabled = 1
                     AND (project_id IS NULL OR project_id IN (SELECT id FROM projects))",
                    [&id],
                )
            })
            .await
    }

    /// Whether a scheduled time already had its run, or was let go.
    pub(crate) async fn settled(&self, id: &str, key: &str) -> Result<bool, StoreError> {
        let (id, key) = (id.to_string(), key.to_string());
        self.db.call(move |conn| Ok(conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM automation_runs WHERE automation_id=?1 AND trigger_dedup_key=?2
             UNION ALL SELECT 1 FROM retired_triggers WHERE automation_id=?1 AND trigger_dedup_key=?2)",
            params![id,key], |row| row.get(0))?)).await
    }

    /// Scheduled times that will have no run, and what to tell the person about them.
    pub(crate) async fn let_go(
        &self,
        id: &str,
        keys: Vec<String>,
        missed: Option<MissedRun>,
    ) -> Result<(), StoreError> {
        let id = id.to_string();
        self.db
            .call(move |conn| {
                let tx = conn.transaction()?;
                for key in keys {
                    tx.execute(
                        "INSERT OR IGNORE INTO retired_triggers (automation_id, trigger_dedup_key) VALUES (?1, ?2)",
                        params![id, key],
                    )?;
                }
                if let Some(missed) = missed {
                    tx.execute(
                        "UPDATE automations SET missed_at = ?2, missed_reason = ?3 WHERE id = ?1",
                        params![id, missed.due_at, missed.reason.map(miss_reason_to_db)],
                    )?;
                }
                Ok(tx.commit()?)
            })
            .await
    }

    /// The person has seen everything this automation did so far.
    pub(crate) async fn mark_news_seen(&self, id: &str) -> Result<(), StoreError> {
        let id = id.to_string();
        self.db
            .call(move |conn| {
                let sql = "UPDATE automations SET news_seen_at = ?2 WHERE id = ?1";
                match conn.execute(sql, params![id, epoch_ms_now()])? {
                    0 => Err(not_found(&id)),
                    _ => Ok(()),
                }
            })
            .await
    }

    pub async fn list(&self) -> Result<Vec<AutomationRecord>, StoreError> {
        self.db
            .call(|conn| query_all(conn, "SELECT * FROM automations ORDER BY created_at", []))
            .await
    }

    pub(crate) async fn list_enabled(&self) -> Result<Vec<AutomationRecord>, StoreError> {
        self.db
            .call(|conn| {
                query_all(
                    conn,
                    "SELECT * FROM automations WHERE enabled = 1 ORDER BY created_at",
                    [],
                )
            })
            .await
    }

    pub async fn update(
        &self,
        id: &str,
        expected_updated_at: i64,
        input: AutomationCreateInput,
    ) -> Result<AutomationRecord, StoreError> {
        let id = id.to_string();
        self.db
            .call(move |conn| {
                let tx = conn.transaction()?;
                let changed = tx.execute(
                    "UPDATE automations SET name = ?2, description = ?3, scope = ?4, project_id = ?5, definition = ?6, updated_at = MAX(updated_at + 1, ?7) WHERE id = ?1 AND updated_at = ?8",
                    params![
                        id,
                        input.name,
                        input.description,
                        scope_to_db(input.scope),
                        input.project_id,
                        serde_json::to_string(&input.definition)?,
                        epoch_ms_now(),
                        expected_updated_at,
                    ],
                )?;
                let record = require(&tx, &id)?;
                if changed == 0 {
                    return Err(StoreError::AutomationChanged);
                }
                tx.commit()?;
                Ok(record)
            })
            .await
    }

    pub async fn set_enabled(
        &self,
        id: &str,
        enabled: bool,
    ) -> Result<AutomationRecord, StoreError> {
        let id = id.to_string();
        self.db
            .call(move |conn| {
                let changed = conn.execute(
                    "UPDATE automations SET enabled = ?2, updated_at = MAX(updated_at + 1, ?3) WHERE id = ?1",
                    params![id, enabled as i64, epoch_ms_now()],
                )?;
                if changed == 0 {
                    return Err(not_found(&id));
                }
                require(conn, &id)
            })
            .await
    }

    pub(crate) async fn runs_for_deletion(
        &self,
        id: &str,
    ) -> Result<Vec<(String, bool)>, StoreError> {
        let id = id.to_owned();
        self.db.call(move |conn| {
            let mut stmt = conn.prepare(
                "SELECT id, status IN ('running','waiting') FROM automation_runs WHERE automation_id = ?1",
            )?;
            let rows = stmt.query_map([id], |row| Ok((row.get(0)?, row.get(1)?)))?;
            Ok(rows.collect::<Result<_, _>>()?)
        }).await
    }

    pub(crate) async fn delete(&self, id: &str, runs: Vec<String>) -> Result<bool, StoreError> {
        let id = id.to_owned();
        self.db
            .call(move |conn| {
                let changed = conn.execute(
                    "DELETE FROM automations WHERE id = ?1 AND
                 NOT EXISTS (SELECT 1 FROM automation_runs r WHERE r.automation_id = ?1
                   AND (r.id NOT IN (SELECT value FROM json_each(?2))
                     OR EXISTS (SELECT 1 FROM chats c WHERE c.automation_run_id=r.id
                       AND c.deleted_at IS NULL AND NOT (c.temporary=1 AND c.parent_chat_id IS NOT NULL))))",
                    params![id, serde_json::to_string(&runs)?],
                )?;
                Ok(changed == 1)
            })
            .await
    }
}

impl FromRow for AutomationRecord {
    type Error = StoreError;

    fn from_row(row: &Row<'_>) -> Result<Self, StoreError> {
        let id: String = row.get("id")?;
        Ok(Self {
            name: row.get("name")?,
            description: row.get("description")?,
            scope: enum_column(row, "scope", "automation scope", &id)?,
            project_id: row.get("project_id")?,
            enabled: row.get::<_, SqlBool>("enabled")?.0,
            definition: json_column(row, "definition", "automation definition", &id)?,
            created_at: row.get("created_at")?,
            updated_at: row.get("updated_at")?,
            missed: missed_run(row, &id)?,
            news_seen_at: row.get("news_seen_at")?,
            id,
        })
    }
}

fn missed_run(row: &Row<'_>, id: &str) -> Result<Option<MissedRun>, StoreError> {
    let Some(due_at) = row.get("missed_at")? else {
        return Ok(None);
    };
    let reason: Option<String> = row.get("missed_reason")?;
    let reason = reason
        .map(|raw| parse_db_enum(&raw, "miss reason", id))
        .transpose()?;
    Ok(Some(MissedRun { due_at, reason }))
}

fn get_by_id(conn: &Connection, id: &str) -> Result<Option<AutomationRecord>, StoreError> {
    query_opt(conn, "SELECT * FROM automations WHERE id = ?1", [id])
}

fn require(conn: &Connection, id: &str) -> Result<AutomationRecord, StoreError> {
    get_by_id(conn, id)?.ok_or_else(|| not_found(id))
}

fn not_found(id: &str) -> StoreError {
    StoreError::NotFound {
        kind: "automation",
        id: id.to_string(),
    }
}

fn miss_reason_to_db(reason: MissReason) -> &'static str {
    match reason {
        MissReason::Asleep => "asleep",
        MissReason::Off => "off",
    }
}

fn scope_to_db(scope: AutomationScope) -> &'static str {
    match scope {
        AutomationScope::Global => "global",
        AutomationScope::Project => "project",
    }
}
