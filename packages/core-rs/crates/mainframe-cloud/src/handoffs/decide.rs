//! The answers that end an offer or carry it on. The first of two conflicting ones wins.
use super::{HandoffOffer, HandoffStatus, expire, get, missing};
use crate::ApiError;
use crate::access::{Access, is_live_membership};
use crate::relay::keys;
use crate::store::now;
use rusqlite::{Transaction, params};

pub(crate) enum Decision {
    Accept,
    Decline,
    Withdraw,
    /// Withdraws an offer nobody accepted, because its chat goes elsewhere.
    Supersede,
    /// Names the worker that has the copy, so no other one makes a second chat of it.
    Complete {
        key: String,
    },
}

impl Decision {
    /// Whether an offer in `status` can still take this decision.
    fn follows(&self, status: HandoffStatus) -> bool {
        match self {
            Self::Accept | Self::Supersede => status == HandoffStatus::Pending,
            Self::Decline | Self::Withdraw => {
                matches!(status, HandoffStatus::Pending | HandoffStatus::Accepted)
            }
            Self::Complete { .. } => status == HandoffStatus::Accepted,
        }
    }

    fn too_late(&self, status: HandoffStatus) -> ApiError {
        if matches!(self, Self::Supersede) && status == HandoffStatus::Accepted {
            return ApiError::conflict(
                "handoff_accepted",
                "This hand-off was accepted. Take the session back before you give it to someone else.",
            );
        }
        ApiError::conflict(
            "handoff_decided",
            "This hand-off has moved on. Refresh to see its current state.",
        )
    }
}

fn taken() -> ApiError {
    ApiError::conflict(
        "handoff_taken",
        "You took this session over on another of your workers.",
    )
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
    let (actor, status, target) = match &action {
        Decision::Accept => (&offer.recipient_id, HandoffStatus::Accepted, "accepted"),
        Decision::Decline => (&offer.recipient_id, HandoffStatus::Declined, "declined"),
        Decision::Withdraw | Decision::Supersede => {
            (&offer.owner_id, HandoffStatus::Withdrawn, "withdrawn")
        }
        Decision::Complete { .. } => (&offer.recipient_id, HandoffStatus::Completed, "completed"),
    };
    if actor != access.membership_id() {
        return Err(missing());
    }
    let key = match &action {
        Decision::Complete { key } => Some(keys::register(tx, access, key)?.public_key),
        _ => None,
    };
    if offer.status == status {
        let elsewhere = offer.completed_key.is_some() && offer.completed_key != key;
        return if elsewhere { Err(taken()) } else { Ok(offer) };
    }
    if offer.status == HandoffStatus::Expired {
        return Err(ApiError::gone("handoff_expired", "This hand-off expired."));
    }
    if !action.follows(offer.status) {
        return Err(action.too_late(offer.status));
    }
    if !is_live_membership(tx, project, &offer.owner_id)?
        || !is_live_membership(tx, project, &offer.recipient_id)?
    {
        return Err(missing());
    }
    tx.execute(
        "UPDATE handoff_offers SET status=?2,decided_at=?3,completed_key=?4 WHERE id=?1",
        params![id, target, now(), key],
    )?;
    get(tx, access, id)
}
