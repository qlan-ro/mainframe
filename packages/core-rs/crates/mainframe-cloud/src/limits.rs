use rusqlite::Transaction;

use crate::access::Access;
use crate::error::ApiError;
use crate::identity::VerifiedMember;
use crate::store::ensure_user;

pub(crate) const WORKER_TICKETS_PER_PERSON: usize = 64;
/// An app holds one per bot, or two while it renews. That is 60 bots on a desktop and a phone, and
/// the ones a restart leaves for their last five minutes.
pub(crate) const BOT_TICKETS_PER_PERSON: usize = 256;

pub(crate) fn ticket_limit<'a>(
    access: &Access,
    per_person: usize,
    tickets: impl ExactSizeIterator<Item = (&'a str, &'a str)>,
) -> bool {
    let total = tickets.len();
    let mut person = 0;
    let mut project = 0;
    for (user_id, project_id) in tickets {
        person += usize::from(user_id == access.user_id);
        project += usize::from(project_id == access.project.id);
    }
    person >= per_person || project >= 512 || total >= 16384
}

/// How often one account may try invitation links.
pub(crate) fn invitation_attempts(
    tx: &Transaction<'_>,
    member: &VerifiedMember,
) -> Result<(), ApiError> {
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
