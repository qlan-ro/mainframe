//! `session_move_requests` (migration 73): an agent's request to continue its
//! chat elsewhere. A chat has at most one waiting, and a decided one stays decided.

use mainframe_types::session_move::{
    MoveRequest, MoveRequestStatus, MoveTarget, MoveTargetKind, NewMoveRequest,
};
use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::DbError;

const SELECT: &str = "SELECT id, chat_id, target_kind, target_name, reason, next_step, status, \
     created_at, decided_at FROM session_move_requests";

fn kind_str(kind: MoveTargetKind) -> &'static str {
    match kind {
        MoveTargetKind::Worker => "worker",
        MoveTargetKind::Member => "member",
    }
}

fn status_str(status: MoveRequestStatus) -> &'static str {
    match status {
        MoveRequestStatus::Pending => "pending",
        MoveRequestStatus::Withdrawn => "withdrawn",
        MoveRequestStatus::Declined => "declined",
        MoveRequestStatus::Accepted => "accepted",
    }
}

fn parse_status(raw: &str) -> MoveRequestStatus {
    match raw {
        "withdrawn" => MoveRequestStatus::Withdrawn,
        "declined" => MoveRequestStatus::Declined,
        "accepted" => MoveRequestStatus::Accepted,
        _ => MoveRequestStatus::Pending,
    }
}

fn read(row: &Row<'_>) -> rusqlite::Result<MoveRequest> {
    let kind: Option<String> = row.get(2)?;
    let name: Option<String> = row.get(3)?;
    let status: String = row.get(6)?;
    Ok(MoveRequest {
        id: row.get(0)?,
        chat_id: row.get(1)?,
        target: kind.zip(name).map(|(kind, name)| MoveTarget {
            kind: if kind == "member" {
                MoveTargetKind::Member
            } else {
                MoveTargetKind::Worker
            },
            name,
        }),
        reason: row.get(4)?,
        next_step: row.get(5)?,
        status: parse_status(&status),
        created_at: row.get(7)?,
        decided_at: row.get(8)?,
    })
}

/// Records the request, or returns the one already waiting in the chat.
pub fn propose(
    db: &Connection,
    chat_id: &str,
    request: &NewMoveRequest,
) -> Result<MoveRequest, DbError> {
    let target = request.target.as_ref();
    db.execute(
        "INSERT INTO session_move_requests
             (id, chat_id, target_kind, target_name, reason, next_step, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(chat_id) WHERE status = 'pending' DO NOTHING",
        params![
            nanoid::nanoid!(),
            chat_id,
            target.map(|t| kind_str(t.kind)),
            target.map(|t| &t.name),
            request.reason,
            request.next_step,
            now_iso8601()
        ],
    )?;
    Ok(db.query_row(
        &format!("{SELECT} WHERE chat_id = ? AND status = 'pending'"),
        [chat_id],
        read,
    )?)
}

/// The chat's requests, oldest first.
pub fn list(db: &Connection, chat_id: &str) -> Result<Vec<MoveRequest>, DbError> {
    let mut stmt = db.prepare(&format!(
        "{SELECT} WHERE chat_id = ? ORDER BY created_at, rowid"
    ))?;
    Ok(stmt.query_map([chat_id], read)?.collect::<Result<_, _>>()?)
}

/// Withdraws the chat's waiting request, if any; returns whether one waited.
pub fn withdraw(db: &Connection, chat_id: &str) -> Result<bool, DbError> {
    let changed = db.execute(
        "UPDATE session_move_requests SET status = 'withdrawn', decided_at = ?2
         WHERE chat_id = ?1 AND status = 'pending'",
        params![chat_id, now_iso8601()],
    )?;
    Ok(changed == 1)
}

/// Accepts the waiting request `id` for move `move_id`. Repeating the same
/// accept succeeds; a request that ended any other way is left alone.
pub fn accept(db: &Connection, chat_id: &str, id: &str, move_id: &str) -> Result<bool, DbError> {
    db.execute(
        "UPDATE session_move_requests SET status = 'accepted', decided_at = ?4, move_id = ?3
         WHERE chat_id = ?1 AND id = ?2 AND status = 'pending'",
        params![chat_id, id, move_id, now_iso8601()],
    )?;
    Ok(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM session_move_requests
         WHERE chat_id = ?1 AND id = ?2 AND status = 'accepted' AND move_id = ?3)",
        [chat_id, id, move_id],
        |row| row.get(0),
    )?)
}

pub fn find(db: &Connection, chat_id: &str, id: &str) -> Result<Option<MoveRequest>, DbError> {
    Ok(db
        .query_row(
            &format!("{SELECT} WHERE chat_id = ? AND id = ?"),
            [chat_id, id],
            read,
        )
        .optional()?)
}

/// Settles the chat's request `id` while it still waits; returns whether it did.
pub fn decide(
    db: &Connection,
    chat_id: &str,
    id: &str,
    status: MoveRequestStatus,
) -> Result<bool, DbError> {
    if status == MoveRequestStatus::Pending {
        return Err(DbError::Invalid("Choose how the request ended.".into()));
    }
    let changed = db.execute(
        "UPDATE session_move_requests SET status = ?3, decided_at = ?4
         WHERE chat_id = ?1 AND id = ?2 AND status = 'pending'",
        params![chat_id, id, status_str(status), now_iso8601()],
    )?;
    Ok(changed == 1)
}

#[cfg(test)]
#[path = "session_move_requests_tests.rs"]
mod tests;
