use rusqlite::Transaction;

use crate::error::ApiError;

pub(super) fn reject_former_member(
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
