use rusqlite::{OptionalExtension, Row, Transaction};
use serde::Serialize;

use super::unavailable;
use crate::access::Access;
use crate::error::ApiError;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Share {
    pub(crate) id: String,
    pub(crate) project_id: String,
    pub(crate) source_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    worker_id: Option<String>,
    pub(crate) owner_id: String,
    pub(crate) revision: i64,
    audience: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    membership_ids: Option<Vec<String>>,
    created_at: String,
    /// Absent until the session has a title of its own.
    #[serde(skip_serializing_if = "Option::is_none")]
    title: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ShareDetail {
    #[serde(flatten)]
    share: Share,
    viewer_membership_id: String,
}

const VISIBLE: &str = "
    SELECT s.id, s.project_id, s.source_id, s.owner_id, s.revision, s.audience, s.created_at, s.worker_id, s.title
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
        title: row.get(8)?,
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

pub(crate) fn get(tx: &Transaction<'_>, access: &Access, id: &str) -> Result<Share, ApiError> {
    let viewer = access.membership_id();
    tx.query_row(
        &format!("{VISIBLE} AND s.id = ?3"),
        [access.project.id.as_str(), viewer, id],
        |row| read(tx, viewer, row),
    )
    .optional()?
    .ok_or_else(unavailable)
}

/// Whether a share the caller could read ended because its session became
/// another conversation.
fn history_changed(tx: &Transaction<'_>, access: &Access, id: &str) -> Result<bool, ApiError> {
    Ok(tx.query_row(
        "SELECT EXISTS (SELECT 1 FROM shares s
           JOIN memberships author ON author.id = s.owner_id AND author.ended_at IS NULL
         WHERE s.id = ?1 AND s.project_id = ?2 AND s.end_reason = 'history_changed'
           AND (s.owner_id = ?3 OR s.audience = 'project' OR EXISTS (
             SELECT 1 FROM share_recipients WHERE share_id = s.id AND membership_id = ?3))
           AND (s.worker_id IS NULL OR EXISTS (
             SELECT 1 FROM live_worker_grants g JOIN memberships m ON m.id = g.membership_id
             WHERE g.worker_id = s.worker_id AND g.membership_id = ?3 AND NOT EXISTS (
               SELECT 1 FROM worker_share_exclusions x
               WHERE x.share_id = s.id AND x.user_id = m.user_id))))",
        [id, access.project.id.as_str(), access.membership_id()],
        |row| row.get(0),
    )?)
}

pub(crate) fn detail(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
) -> Result<ShareDetail, ApiError> {
    if history_changed(tx, access, id)? {
        return Err(ApiError::gone(
            "share_history_changed",
            "This session no longer holds the conversation that was shared.",
        ));
    }
    Ok(ShareDetail {
        share: get(tx, access, id)?,
        viewer_membership_id: access.membership_id().to_owned(),
    })
}
