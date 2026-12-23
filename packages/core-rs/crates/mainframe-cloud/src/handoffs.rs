//! A chat offered to another member. The conversation and files stay on the owner's worker.
use crate::ApiError;
use crate::access::{Access, is_live_membership};
use crate::store::{new_id, now};
use crate::validate::{TITLE_MAX, client_id, required_text};
use rusqlite::{OptionalExtension, Row, Transaction, params};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HandoffStatus {
    Pending,
    /// The recipient chose a worker; the source still answers until the move completes.
    Accepted,
    Completed,
    Declined,
    Withdrawn,
    Expired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffOffer {
    pub id: String,
    pub project_id: String,
    pub owner_id: String,
    pub recipient_id: String,
    /// Names the chat to its own worker without exposing the chat ID.
    pub source_id: String,
    pub title: String,
    pub status: HandoffStatus,
    pub created_at: String,
    pub expires_at: String,
    pub decided_at: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewHandoffOffer {
    pub request_id: String,
    pub source_id: String,
    pub recipient_id: String,
    pub title: String,
}

const SELECT:&str="SELECT id,project_id,owner_id,recipient_id,source_id,title,status,created_at,decided_at,expires_at
    FROM handoff_offers WHERE project_id=?1 AND (owner_id=?2 OR recipient_id=?2)";

fn read(row: &Row<'_>) -> rusqlite::Result<HandoffOffer> {
    let status = match row.get::<_, String>(6)?.as_str() {
        "pending" => HandoffStatus::Pending,
        "accepted" => HandoffStatus::Accepted,
        "completed" => HandoffStatus::Completed,
        "declined" => HandoffStatus::Declined,
        "withdrawn" => HandoffStatus::Withdrawn,
        "expired" => HandoffStatus::Expired,
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    Ok(HandoffOffer {
        id: row.get(0)?,
        project_id: row.get(1)?,
        owner_id: row.get(2)?,
        recipient_id: row.get(3)?,
        source_id: row.get(4)?,
        title: row.get(5)?,
        status,
        created_at: row.get(7)?,
        decided_at: row.get(8)?,
        expires_at: row.get(9)?,
    })
}

fn expire(tx: &Transaction<'_>, project: &str) -> Result<(), ApiError> {
    tx.execute(
        "UPDATE handoff_offers SET status='expired',decided_at=expires_at
        WHERE project_id=?1 AND status='pending' AND expires_at<=?2",
        params![project, now()],
    )?;
    Ok(())
}

pub(crate) fn withdraw_for(
    tx: &Transaction<'_>,
    project: &str,
    member: &str,
) -> Result<(), ApiError> {
    expire(tx, project)?;
    tx.execute("UPDATE handoff_offers SET status='withdrawn',decided_at=?3
        WHERE project_id=?1 AND (owner_id=?2 OR recipient_id=?2) AND status IN ('pending','accepted')",
        params![project,member,now()])?;
    Ok(())
}

fn missing() -> ApiError {
    ApiError::not_found("handoff_not_found", "This hand-off is unavailable.")
}

pub(crate) fn get(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
) -> Result<HandoffOffer, ApiError> {
    tx.query_row(
        &format!("{SELECT} AND id=?3"),
        params![access.project.id, access.membership_id(), id],
        read,
    )
    .optional()?
    .ok_or_else(missing)
}

pub(crate) fn list(tx: &Transaction<'_>, access: &Access) -> Result<Vec<HandoffOffer>, ApiError> {
    expire(tx, &access.project.id)?;
    let mut statement = tx.prepare(&format!("{SELECT} ORDER BY created_at DESC,id"))?;
    let rows = statement.query_map(params![access.project.id, access.membership_id()], read)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn retry(
    tx: &Transaction<'_>,
    access: &Access,
    body: &NewHandoffOffer,
) -> Result<Option<HandoffOffer>, ApiError> {
    let found = tx
        .query_row(
            &format!("{SELECT} AND owner_id=?2 AND request_id=?3"),
            params![access.project.id, access.membership_id(), body.request_id],
            read,
        )
        .optional()?;
    if let Some(offer) = &found
        && (offer.recipient_id != body.recipient_id
            || offer.source_id != body.source_id
            || offer.title != body.title)
    {
        return Err(ApiError::conflict(
            "request_id_reused",
            "This request already created a different hand-off.",
        ));
    }
    Ok(found)
}

pub(crate) fn create(
    tx: &Transaction<'_>,
    access: &Access,
    mut body: NewHandoffOffer,
) -> Result<HandoffOffer, ApiError> {
    let owner = access.membership_id();
    let project = &access.project.id;
    client_id("requestId", &body.request_id)?;
    client_id("sourceId", &body.source_id)?;
    body.title = required_text("title", &body.title, TITLE_MAX)?;
    expire(tx, project)?;
    if let Some(existing) = retry(tx, access, &body)? {
        return Ok(existing);
    }
    if owner == body.recipient_id || !is_live_membership(tx, project, &body.recipient_id)? {
        return Err(ApiError::bad_request(
            "invalid_recipient",
            "Choose another current member of this project.",
        ));
    }
    let id = new_id();
    let added = tx.execute(
        "INSERT INTO handoff_offers
        (id,project_id,owner_id,recipient_id,source_id,title,request_id,created_at)
        VALUES (?1,?2,?3,?4,?5,?6,?7,?8)
        ON CONFLICT(owner_id,source_id) WHERE status IN ('pending','accepted') DO NOTHING",
        params![
            id,
            project,
            owner,
            body.recipient_id,
            body.source_id,
            body.title,
            body.request_id,
            now()
        ],
    )?;
    if added == 0 {
        return Err(ApiError::conflict(
            "handoff_open",
            "This chat already has an open hand-off.",
        ));
    }
    crate::notices::chat(tx, access, &id, &body.recipient_id)?;
    get(tx, access, &id)
}

/// Ties an accepted offer to the first source worker that asks. False while the recipient has not
/// answered yet. A repeated poll writes nothing, because each write rechecks every live stream.
pub(crate) fn bind(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    key: &str,
) -> Result<bool, ApiError> {
    let (accepted, bound): (bool, Option<String>) = tx
        .query_row(
            "SELECT status='accepted',public_key FROM handoff_offers
             WHERE id=?1 AND project_id=?2 AND owner_id=?3 AND (status='accepted'
                OR (status='pending' AND expires_at>?4))",
            params![id, access.project.id, access.membership_id(), now()],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or_else(missing)?;
    match bound {
        _ if !accepted => Ok(false),
        Some(bound) if bound == key => Ok(true),
        Some(_) => Err(missing()),
        None => {
            tx.execute(
                "UPDATE handoff_offers SET public_key=?2 WHERE id=?1",
                [id, key],
            )?;
            Ok(true)
        }
    }
}

pub(crate) enum Decision {
    Accept,
    Decline,
    Withdraw,
    Complete,
}

impl Decision {
    /// Whether an offer in `status` can still take this decision.
    fn follows(&self, status: HandoffStatus) -> bool {
        match self {
            Self::Accept | Self::Decline => status == HandoffStatus::Pending,
            Self::Withdraw => matches!(status, HandoffStatus::Pending | HandoffStatus::Accepted),
            Self::Complete => status == HandoffStatus::Accepted,
        }
    }
}

pub(crate) fn decide(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    action: Decision,
) -> Result<HandoffOffer, ApiError> {
    let project = &access.project.id;
    expire(tx, project)?;
    let offer = get(tx, access, id)?;
    let (actor, status, target) = match action {
        Decision::Accept => (&offer.recipient_id, HandoffStatus::Accepted, "accepted"),
        Decision::Decline => (&offer.recipient_id, HandoffStatus::Declined, "declined"),
        Decision::Withdraw => (&offer.owner_id, HandoffStatus::Withdrawn, "withdrawn"),
        Decision::Complete => (&offer.recipient_id, HandoffStatus::Completed, "completed"),
    };
    if actor != access.membership_id() {
        return Err(missing());
    }
    if offer.status == status {
        return Ok(offer);
    }
    if offer.status == HandoffStatus::Expired {
        return Err(ApiError::gone("handoff_expired", "This hand-off expired."));
    }
    if !action.follows(offer.status) {
        return Err(ApiError::conflict(
            "handoff_decided",
            "This hand-off has moved on. Refresh to see its current state.",
        ));
    }
    if !is_live_membership(tx, project, &offer.owner_id)?
        || !is_live_membership(tx, project, &offer.recipient_id)?
    {
        return Err(missing());
    }
    tx.execute(
        "UPDATE handoff_offers SET status=?2,decided_at=?3 WHERE id=?1",
        params![id, target, now()],
    )?;
    get(tx, access, id)
}
