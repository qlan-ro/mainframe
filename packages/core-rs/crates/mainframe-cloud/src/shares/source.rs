use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::{read, unavailable};
use crate::ApiError;
use crate::access::{Access, project_view};

#[derive(Serialize)]
pub(crate) struct Credential {
    ticket: String,
}

pub(crate) fn issue(
    tx: &Transaction<'_>,
    access: &Access,
    share: &str,
) -> Result<Credential, ApiError> {
    if read::get(tx, access, share)?.owner_id != access.membership_id() {
        return Err(unavailable());
    }
    let ticket = URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>());
    tx.execute(
        "INSERT INTO branch_sources(share_id,ticket_hash) VALUES (?1,?2)
         ON CONFLICT(share_id) DO UPDATE SET ticket_hash=excluded.ticket_hash",
        params![share, Sha256::digest(ticket.as_bytes()).as_slice()],
    )?;
    Ok(Credential { ticket })
}

pub(crate) fn lookup(
    tx: &Transaction<'_>,
    ticket: &str,
    source: &str,
) -> Result<(Access, String), ApiError> {
    let (project, user, id): (String, String, String) = tx
        .query_row(
            "SELECT s.project_id, m.user_id, s.id FROM branch_sources b
         JOIN shares s ON s.id=b.share_id
         JOIN memberships m ON m.id=s.owner_id AND m.project_id=s.project_id
         WHERE b.ticket_hash=?1 AND s.source_id=?2 AND m.ended_at IS NULL AND s.revoked_at IS NULL",
            params![Sha256::digest(ticket.as_bytes()).as_slice(), source],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?
        .ok_or_else(unavailable)?;
    let project = project_view(tx, &user, &project)?.ok_or_else(unavailable)?;
    Ok((
        Access {
            project,
            user_id: user,
            session_id: None,
        },
        id,
    ))
}
