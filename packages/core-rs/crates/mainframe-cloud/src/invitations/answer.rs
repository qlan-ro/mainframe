use rusqlite::{Transaction, params};

use super::{lookup, pending, reserved};
use crate::access::{project_view, require_member};
use crate::error::ApiError;
use crate::identity::VerifiedMember;
use crate::model::Project;
use crate::projects::insert_membership;
use crate::relay::keys;
use crate::store::ensure_user;

fn reject_former_member(
    tx: &Transaction<'_>,
    invitation_id: &str,
    user_id: &str,
) -> Result<(), ApiError> {
    let ended_since: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM invitations i
         JOIN memberships m ON m.project_id = i.project_id
         WHERE i.id = ?1 AND m.user_id = ?2 AND m.ended_at > i.created_at)",
        [invitation_id, user_id],
        |row| row.get(0),
    )?;
    if ended_since {
        return Err(ApiError::gone(
            "membership_ended",
            "Your access ended after this link was created. Ask the owner for a new link.",
        ));
    }
    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Acceptance {
    link: String,
    public_key: String,
    proof: String,
}

/// Accepts an invitation into a new membership. Repeating it while that
/// membership is live returns the same project; it never revives ended access.
pub(crate) fn accept(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
    Acceptance {
        link,
        public_key,
        proof,
    }: &Acceptance,
) -> Result<Project, ApiError> {
    keys::proof(proof)?;
    let user_id = ensure_user(tx, member)?;
    let stored = lookup(tx, link)?;
    let project_id = stored.invitation.project_id.as_str();
    if let Some(project) = project_view(tx, &user_id, project_id)? {
        if stored.membership_id.as_ref() == Some(&project.membership_id) {
            return Ok(project);
        }
        pending(&stored)?;
        return Err(ApiError::conflict(
            "already_member",
            "You already belong to this project.",
        ));
    }
    pending(&stored)?;
    reject_former_member(tx, &stored.invitation.id, &user_id)?;
    let membership_id = reserved(&stored.invitation.id, &user_id);
    insert_membership(tx, &membership_id, project_id, &user_id, "member")?;
    crate::workers::join(tx, project_id, &membership_id)?;
    let access = require_member(tx, member, project_id)?;
    keys::register(tx, &access, public_key)?;
    tx.execute(
        "UPDATE invitations SET status='accepted',membership_id=?2,invitee_key=?3,invitee_proof=?4
         WHERE id=?1",
        params![stored.invitation.id, membership_id, public_key, proof],
    )?;
    Ok(access.project)
}

pub(crate) fn decline(tx: &Transaction<'_>, link: &str) -> Result<(), ApiError> {
    let stored = lookup(tx, link)?;
    if stored.status == "declined" {
        return Ok(());
    }
    pending(&stored)?;
    tx.execute(
        "UPDATE invitations SET status='declined' WHERE id=?1",
        [stored.invitation.id],
    )?;
    Ok(())
}
