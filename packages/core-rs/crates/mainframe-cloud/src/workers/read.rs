use rusqlite::{OptionalExtension, Row, Transaction, params};
use serde::Serialize;

use crate::access::Access;
use crate::error::ApiError;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Worker {
    id: String,
    project_id: String,
    pub(super) name: String,
    pub(super) public_id: String,
    pub(super) revision: i64,
    pub(super) retired_at: Option<String>,
    pub(super) project_wide: bool,
    workspace_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    granted_membership_ids: Option<Vec<String>>,
}

const VISIBLE: &str = "
    SELECT w.id, w.project_id, w.name, w.public_id, w.revision, w.retired_at, g.workspace_id,
           w.project_wide
    FROM project_workers w
    LEFT JOIN live_worker_grants g ON g.worker_id = w.id AND g.membership_id = ?2
    WHERE w.project_id = ?1 AND (?3 OR g.workspace_id IS NOT NULL)";

fn read(tx: &Transaction<'_>, owner: bool, row: &Row<'_>) -> rusqlite::Result<Worker> {
    let id: String = row.get(0)?;
    let granted_membership_ids = if owner {
        let mut stmt = tx.prepare_cached(
            "SELECT membership_id FROM live_worker_grants WHERE worker_id = ?1 ORDER BY membership_id",
        )?;
        let ids = stmt.query_map([&id], |r| r.get(0))?;
        Some(ids.collect::<Result<_, _>>()?)
    } else {
        None
    };
    Ok(Worker {
        id,
        project_id: row.get(1)?,
        name: row.get(2)?,
        public_id: row.get(3)?,
        revision: row.get(4)?,
        retired_at: row.get(5)?,
        workspace_id: row.get(6)?,
        project_wide: row.get(7)?,
        granted_membership_ids,
    })
}

pub(crate) fn list(tx: &Transaction<'_>, access: &Access) -> Result<Vec<Worker>, ApiError> {
    let mut stmt = tx.prepare(&format!("{VISIBLE} ORDER BY w.name COLLATE NOCASE, w.id"))?;
    let rows = stmt.query_map(
        params![access.project.id, access.membership_id(), access.is_owner()],
        |row| read(tx, access.is_owner(), row),
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn get(tx: &Transaction<'_>, access: &Access, id: &str) -> Result<Worker, ApiError> {
    tx.query_row(
        &format!("{VISIBLE} AND w.id = ?4"),
        params![
            access.project.id,
            access.membership_id(),
            access.is_owner(),
            id
        ],
        |row| read(tx, access.is_owner(), row),
    )
    .optional()?
    .ok_or_else(|| ApiError::not_found("worker_not_found", "This worker is unavailable."))
}

pub(crate) fn require_grant(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
) -> Result<(), ApiError> {
    let granted: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM live_worker_grants
         WHERE worker_id = ?1 AND project_id = ?2 AND membership_id = ?3)",
        [id, &access.project.id, access.membership_id()],
        |row| row.get(0),
    )?;
    if !granted {
        return Err(ApiError::not_found(
            "worker_not_found",
            "This worker is unavailable.",
        ));
    }
    Ok(())
}
