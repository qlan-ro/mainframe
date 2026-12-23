use crate::{ApiError, access::Access};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use mainframe_branch_channel::Peer;
use rusqlite::{OptionalExtension, Transaction, params};

/// Keys and invitation proofs are both 32 bytes. Cloud cannot check more than that.
fn is_opaque(value: &str) -> bool {
    value.len() == 43
        && URL_SAFE_NO_PAD
            .decode(value)
            .is_ok_and(|b| b.len() == 32 && b != [0; 32])
}

pub(crate) fn proof(value: &str) -> Result<(), ApiError> {
    if is_opaque(value) {
        return Ok(());
    }
    Err(ApiError::bad_request(
        "invalid_proof",
        "Update Mainframe and use the complete invitation link.",
    ))
}

pub(crate) fn register(tx: &Transaction<'_>, access: &Access, key: &str) -> Result<Peer, ApiError> {
    if !is_opaque(key) {
        return Err(ApiError::bad_request(
            "invalid_key",
            "Check the device key.",
        ));
    }
    let count: i64 = tx.query_row(
        "SELECT count(*) FROM device_keys WHERE user_id=?1 AND public_key<>?2",
        params![access.user_id, key],
        |r| r.get(0),
    )?;
    if count >= 64 {
        return Err(ApiError::conflict(
            "device_limit",
            "This account has too many registered devices.",
        ));
    }
    tx.execute(
        "INSERT OR IGNORE INTO device_keys VALUES(?1,?2)",
        params![access.user_id, key],
    )?;
    Ok(Peer {
        membership_id: access.membership_id().into(),
        user_id: access.user_id.clone(),
        public_key: key.into(),
    })
}

pub(crate) fn lookup(
    tx: &Transaction<'_>,
    project: &str,
    member: &str,
    key: &str,
) -> Result<Peer, ApiError> {
    let user_id = tx
        .query_row(
            "SELECT m.user_id FROM memberships m JOIN device_keys k ON m.user_id=k.user_id
         WHERE m.project_id=?1 AND m.id=?2 AND m.ended_at IS NULL AND k.public_key=?3",
            params![project, member, key],
            |r| r.get(0),
        )
        .optional()?
        .ok_or_else(super::missing)?;
    Ok(Peer {
        membership_id: member.into(),
        user_id,
        public_key: key.into(),
    })
}

pub(crate) fn list(
    tx: &Transaction<'_>,
    access: &Access,
    member: &str,
) -> Result<Vec<String>, ApiError> {
    let mut stmt = tx.prepare(
        "SELECT public_key FROM device_keys k JOIN memberships m ON m.user_id=k.user_id
        WHERE m.project_id=?1 AND m.id=?2 AND m.ended_at IS NULL ORDER BY public_key",
    )?;
    let rows = stmt.query_map(params![access.project.id, member], |r| r.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}
