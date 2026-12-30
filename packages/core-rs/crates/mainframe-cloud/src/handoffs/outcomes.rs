//! How an offer ended, for its two people and for the workers that keep its files.
use super::{COLUMNS, HandoffOffer, expire, missing, read};
use crate::ApiError;
use crate::identity::VerifiedMember;
use crate::projects;
use crate::store::{ensure_user, now};
use rusqlite::{OptionalExtension, Transaction, params};

/// Before the project goes: the chat of an accepted offer may be on both sides, and only this says whose it is.
/// The title goes with the project.
pub(crate) fn keep_outcomes(tx: &Transaction<'_>, project: &str) -> Result<(), ApiError> {
    tx.execute(
        "INSERT INTO handoff_outcomes
         SELECT o.id,o.project_id,s.user_id,r.user_id,o.owner_id,o.recipient_id,o.source_id,
           iif(o.status='completed','completed','withdrawn'),o.created_at,
           iif(o.status='completed',o.decided_at,?2),o.expires_at,o.completed_key
         FROM handoff_offers o JOIN memberships s ON s.id=o.owner_id
           JOIN memberships r ON r.id=o.recipient_id
         WHERE o.project_id=?1 AND o.status IN ('accepted','completed')",
        params![project, now()],
    )?;
    Ok(())
}

fn kept_outcome(
    tx: &Transaction<'_>,
    user: &str,
    project: &str,
    id: &str,
) -> Result<Option<HandoffOffer>, ApiError> {
    Ok(tx
        .query_row(
            "SELECT id,project_id,owner_id,recipient_id,source_id,'',status,created_at,decided_at,
               expires_at,completed_key FROM handoff_outcomes
             WHERE project_id=?1 AND id=?2 AND ?3 IN (owner_user,recipient_user)",
            params![project, id, user],
            read,
        )
        .optional()?)
}

/// What became of an offer, for either of its two people even after they left the
/// project or it was deleted. A worker that still keeps its files has to learn that it ended.
pub(crate) fn outcome(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    project: &str,
    id: &str,
) -> Result<HandoffOffer, ApiError> {
    let user = ensure_user(tx, member)?;
    expire(tx, project)?;
    let sql = format!(
        "SELECT {COLUMNS} FROM handoff_offers WHERE project_id=?1 AND id=?2 AND EXISTS
         (SELECT 1 FROM memberships WHERE user_id=?3 AND id IN (owner_id,recipient_id))"
    );
    let found = tx.query_row(&sql, params![project, id, user], read);
    if let Some(offer) = found.optional()? {
        return Ok(offer);
    }
    if let Some(offer) = kept_outcome(tx, &user, project, id)? {
        return Ok(offer);
    }
    if projects::is_deleted(tx, project)? {
        return Err(ApiError::gone(
            "project_deleted",
            "This project was deleted.",
        ));
    }
    Err(missing())
}
