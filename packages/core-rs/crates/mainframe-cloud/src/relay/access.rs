use super::{keys, missing};
use crate::{ApiError, HandoffStatus, access::Access, handoffs, shares};
use mainframe_branch_channel::{Binding, Kind, Peer};
use rusqlite::{OptionalExtension, Transaction, params};

pub(super) fn share(
    tx: &Transaction<'_>,
    viewer: &Access,
    id: &str,
    peer: Peer,
) -> Result<Binding, ApiError> {
    let share = shares::read::get(tx, viewer, id)?;
    let key: String = tx
        .query_row(
            "SELECT public_key FROM branch_sources WHERE share_id=?1 AND public_key IS NOT NULL",
            [id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(offline)?;
    let owner = keys::lookup(tx, &share.project_id, &share.owner_id, &key)?;
    Ok(Binding {
        kind: Kind::Share,
        project_id: share.project_id,
        resource_id: share.id,
        source_id: share.source_id,
        revision: share.revision.to_string(),
        owner,
        viewer: peer,
    })
}

fn offline() -> ApiError {
    ApiError::conflict("source_offline", "Waiting for the source worker.")
}

pub(super) fn handoff(
    tx: &Transaction<'_>,
    viewer: &Access,
    id: &str,
    peer: Peer,
) -> Result<Binding, ApiError> {
    let offer = handoffs::get(tx, viewer, id)?;
    if offer.status != HandoffStatus::Accepted || offer.recipient_id != viewer.membership_id() {
        return Err(missing());
    }
    let key: String = tx
        .query_row(
            "SELECT public_key FROM handoff_offers WHERE id=?1 AND public_key IS NOT NULL",
            [id],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(offline)?;
    let owner = keys::lookup(tx, &offer.project_id, &offer.owner_id, &key)?;
    Ok(Binding {
        kind: Kind::Handoff,
        project_id: offer.project_id,
        resource_id: offer.id,
        source_id: offer.source_id,
        revision: offer.decided_at.ok_or_else(missing)?,
        owner,
        viewer: peer,
    })
}

pub(super) fn session(tx: &Transaction<'_>, id: Option<&str>, user: &str) -> Result<(), ApiError> {
    if let Some(id) = id
        && !tx
            .prepare_cached(
                "SELECT 1 FROM sessions WHERE id=?1 AND user_id=?2 AND expires>unixepoch()",
            )?
            .exists(params![id, user])?
    {
        return Err(missing());
    }
    Ok(())
}

pub(super) fn verify(tx: &Transaction<'_>, binding: &Binding) -> Result<(), ApiError> {
    let b = binding;
    let peer = keys::lookup(
        tx,
        &b.project_id,
        &b.viewer.membership_id,
        &b.viewer.public_key,
    )?;
    let project =
        crate::access::project_view(tx, &peer.user_id, &b.project_id)?.ok_or_else(missing)?;
    let access = Access {
        user_id: peer.user_id.clone(),
        project,
        session_id: None,
    };
    let read = match b.kind {
        Kind::Share => share,
        Kind::Handoff => handoff,
    };
    if &read(tx, &access, &b.resource_id, peer)? != b {
        return Err(missing());
    }
    Ok(())
}

/// What the invitee left for the inviter. Only the inviter's device can tell whether it is genuine.
pub(super) fn introduction(
    tx: &Transaction<'_>,
    inviter: &Peer,
    invitee: &Peer,
) -> Result<Option<String>, ApiError> {
    Ok(tx
        .query_row(
            "SELECT invitee_proof FROM invitations WHERE invited_by=?1 AND membership_id=?2
             AND invitee_key=?3 AND status='accepted' AND invitee_proof IS NOT NULL",
            params![
                inviter.membership_id,
                invitee.membership_id,
                invitee.public_key
            ],
            |r| r.get(0),
        )
        .optional()?)
}
