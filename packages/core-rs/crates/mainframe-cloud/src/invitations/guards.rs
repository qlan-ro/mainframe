use rusqlite::Transaction;

use crate::error::ApiError;
use crate::identity::VerifiedMember;
use crate::store::ensure_user;

pub(crate) fn rate_limit(tx: &Transaction<'_>, member: &VerifiedMember) -> Result<(), ApiError> {
    let user = ensure_user(tx, member)?;
    let attempts: i64 = tx.query_row(
        "INSERT INTO invitation_attempts VALUES (?1,unixepoch(),1)
         ON CONFLICT(user_id) DO UPDATE SET
         attempts=CASE WHEN started<=unixepoch()-60 THEN 1 ELSE attempts+1 END,
         started=CASE WHEN started<=unixepoch()-60 THEN unixepoch() ELSE started END
         RETURNING attempts",
        [user],
        |r| r.get(0),
    )?;
    if attempts > 20 {
        return Err(ApiError::new(
            axum::http::StatusCode::TOO_MANY_REQUESTS,
            "invitation_limit",
            "Too many invitation attempts. Try again in a minute.",
        ));
    }
    Ok(())
}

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
