use rusqlite::{OptionalExtension, Row, Transaction};
use serde::Serialize;

use super::unavailable;
use crate::access::Access;
use crate::error::ApiError;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Share {
    pub(super) id: String,
    pub(super) project_id: String,
    source_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    worker_id: Option<String>,
    pub(super) owner_id: String,
    pub(super) revision: i64,
    audience: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    membership_ids: Option<Vec<String>>,
    created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ShareDetail {
    #[serde(flatten)]
    share: Share,
    viewer_membership_id: String,
}

const VISIBLE: &str = "
    SELECT s.id, s.project_id, s.source_id, s.owner_id, s.revision, s.audience, s.created_at, s.worker_id
    FROM shares s
    JOIN memberships author ON author.id = s.owner_id AND author.project_id = s.project_id
    WHERE s.project_id = ?1 AND s.revoked_at IS NULL AND author.ended_at IS NULL
      AND (s.worker_id IS NULL OR EXISTS (
        SELECT 1 FROM eligible_worker_viewers WHERE share_id = s.id AND membership_id = ?2
      ))
      AND (s.owner_id = ?2 OR s.audience = 'project' OR EXISTS (
        SELECT 1 FROM share_recipients WHERE share_id = s.id AND membership_id = ?2
      ))";

fn read(tx: &Transaction<'_>, viewer: &str, row: &Row<'_>) -> rusqlite::Result<Share> {
    let mut share = Share {
        id: row.get(0)?,
        project_id: row.get(1)?,
        source_id: row.get(2)?,
        owner_id: row.get(3)?,
        revision: row.get(4)?,
        audience: row.get(5)?,
        membership_ids: None,
        created_at: row.get(6)?,
        worker_id: row.get(7)?,
    };
    if share.owner_id == viewer && share.audience == "selected" {
        let mut stmt = tx.prepare_cached(
            "SELECT r.membership_id FROM share_recipients r
             JOIN memberships m ON m.id = r.membership_id
             WHERE r.share_id = ?1 AND m.ended_at IS NULL ORDER BY r.rowid",
        )?;
        let ids = stmt.query_map([&share.id], |r| r.get(0))?;
        share.membership_ids = Some(ids.collect::<Result<_, _>>()?);
    }
    Ok(share)
}

pub(crate) fn list(tx: &Transaction<'_>, access: &Access) -> Result<Vec<Share>, ApiError> {
    let mut stmt = tx.prepare(&format!("{VISIBLE} ORDER BY s.created_at, s.id"))?;
    let viewer = access.membership_id();
    let rows = stmt.query_map([access.project.id.as_str(), viewer], |row| {
        read(tx, viewer, row)
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(super) fn get(tx: &Transaction<'_>, access: &Access, id: &str) -> Result<Share, ApiError> {
    let viewer = access.membership_id();
    tx.query_row(
        &format!("{VISIBLE} AND s.id = ?3"),
        [access.project.id.as_str(), viewer, id],
        |row| read(tx, viewer, row),
    )
    .optional()?
    .ok_or_else(unavailable)
}

pub(super) fn can_view(
    tx: &Transaction<'_>,
    share: &Share,
    viewer: &str,
) -> Result<bool, ApiError> {
    if !crate::access::is_live_membership(tx, &share.project_id, viewer)? {
        return Ok(false);
    }
    let mut stmt = tx.prepare_cached(&format!("{VISIBLE} AND s.id = ?3"))?;
    Ok(stmt.exists([&share.project_id, viewer, &share.id])?)
}

pub(crate) fn detail(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
) -> Result<ShareDetail, ApiError> {
    Ok(ShareDetail {
        share: get(tx, access, id)?,
        viewer_membership_id: access.membership_id().to_owned(),
    })
}
