//! `session_moves` (migration 62): the destination a coding session moved to.
//! A row freezes its source chat for good; it is never removed or replaced.
//! `arrived_chat_id` (migration 84) is the chat it became there, and `left_out`
//! (migration 94) the new files its owner kept here.

use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::DbError;
use crate::sql_types::JsonCol;

/// `worker_id` and `project_id` name the destination.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceMove {
    pub move_id: String,
    pub worker_id: String,
    pub project_id: String,
    pub fingerprint: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub left_out: Vec<String>,
}

pub fn get(conn: &Connection, chat_id: &str) -> Result<Option<SourceMove>, DbError> {
    let sql = "SELECT move_id, worker_id, project_id, fingerprint, left_out
               FROM session_moves WHERE chat_id = ?1";
    let found = conn.query_row(sql, [chat_id], |row| {
        Ok(SourceMove {
            move_id: row.get(0)?,
            worker_id: row.get(1)?,
            project_id: row.get(2)?,
            fingerprint: row.get(3)?,
            left_out: JsonCol::or_default("session_moves.left_out", row.get(4)?, Vec::new()),
        })
    });
    Ok(found.optional()?)
}

// Both writes test the other table in the INSERT, so a late commit can never undo cancellation.
pub fn resolve(
    conn: &Connection,
    chat_id: &str,
    move_id: &str,
) -> Result<Option<SourceMove>, DbError> {
    conn.execute(
        "INSERT INTO cancelled_session_moves(chat_id, move_id)
         SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM session_moves WHERE chat_id=?1)
         ON CONFLICT DO NOTHING",
        params![chat_id, move_id],
    )?;
    get(conn, chat_id)
}

/// Whether `move_id` was ruled out for this chat, so it can never commit.
pub fn is_cancelled(conn: &Connection, chat_id: &str, move_id: &str) -> Result<bool, DbError> {
    Ok(conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM cancelled_session_moves WHERE chat_id=?1 AND move_id=?2)",
        [chat_id, move_id],
        |row| row.get(0),
    )?)
}

/// Records the move once. Repeating the same record succeeds; any other
/// record for an already moved chat is refused and the first one stays.
pub fn commit(conn: &Connection, chat_id: &str, record: &SourceMove) -> Result<(), DbError> {
    if let Some(existing) = get(conn, chat_id)? {
        if existing == *record {
            return Ok(());
        }
        return Err(DbError::Invalid(format!(
            "Chat {chat_id} already moved under move {}",
            existing.move_id
        )));
    }
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM chats WHERE id = ?1)",
        [chat_id],
        |row| row.get(0),
    )?;
    if !exists {
        return Err(DbError::NotFound {
            entity: "Session",
            id: chat_id.to_owned(),
        });
    }
    let changed = conn.execute(
        "INSERT INTO session_moves
             (chat_id, move_id, worker_id, project_id, fingerprint, committed_at, left_out)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7 WHERE NOT EXISTS (SELECT 1 FROM branch_sources WHERE chat_id=?1)
             AND NOT EXISTS (SELECT 1 FROM cancelled_session_moves WHERE chat_id=?1 AND move_id=?2)",
        params![
            chat_id,
            record.move_id,
            record.worker_id,
            record.project_id,
            record.fingerprint,
            now_iso8601(),
            JsonCol(&record.left_out),
        ],
    )?;
    if changed == 0 {
        return Err(DbError::Invalid(
            "This move was cancelled or the session is being shared. Review it again.".into(),
        ));
    }
    Ok(())
}

/// Records the chat that `moved` became on the owner's other worker, which ends
/// the move. False when that isn't the move of `chat_id`, or it became another chat.
pub fn arrive(
    conn: &Connection,
    chat_id: &str,
    (move_id, fingerprint): (&str, &str),
    arrived: &str,
) -> Result<bool, DbError> {
    Ok(conn.execute(
        "UPDATE session_moves SET arrived_chat_id=?4
         WHERE chat_id=?1 AND move_id=?2 AND fingerprint=?3 AND worker_id NOT LIKE 'member:%'
           AND (arrived_chat_id IS NULL OR arrived_chat_id=?4)",
        [chat_id, move_id, fingerprint, arrived],
    )? == 1)
}

#[cfg(test)]
#[path = "session_moves_tests.rs"]
mod tests;
