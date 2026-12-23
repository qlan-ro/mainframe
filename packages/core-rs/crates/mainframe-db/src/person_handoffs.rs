//! Chats handed from one member to another (migrations 78, 80, 84 and 85). The source keeps
//! a row while its offer is open, also after the chat is deleted, so the offer can
//! be withdrawn. The destination marks the continuation it made.

use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;

use crate::session_moves::{self, SourceMove};
use crate::{DbError, branch_sources};

/// `project_id`, `owner_id` and `recipient_id` are Cloud's project and memberships.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outgoing {
    pub chat_id: String,
    pub project_id: String,
    pub owner_id: String,
    pub recipient_id: String,
    pub fingerprint: String,
    /// What the owner agreed to send, as the worker wrote it. An offer from before migration 84 has none.
    pub agreed: Option<String>,
    /// Unknown until Cloud created the offer.
    pub offer_id: Option<String>,
    /// The copy for the recipient is final, so the chat takes no input until the offer ends.
    pub prepared: bool,
    /// Nothing may be sent any more. Read only, never stored.
    pub chat_deleted: bool,
}

/// A received copy that is not a chat yet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Incoming {
    pub offer_id: String,
    pub project_id: String,
    pub local_project_id: String,
    pub move_id: String,
    pub fingerprint: String,
    pub title: String,
    pub adapter_id: String,
    pub completed: bool,
}

const OUTGOING: &str = "SELECT chat_id,project_id,owner_id,recipient_id,fingerprint,offer_id,
        agreed,prepared_at IS NOT NULL,
        NOT EXISTS (SELECT 1 FROM chats WHERE id=chat_id AND deleted_at IS NULL)
     FROM outgoing_handoffs";

fn read(row: &Row<'_>) -> rusqlite::Result<Outgoing> {
    Ok(Outgoing {
        chat_id: row.get(0)?,
        project_id: row.get(1)?,
        owner_id: row.get(2)?,
        recipient_id: row.get(3)?,
        fingerprint: row.get(4)?,
        offer_id: row.get(5)?,
        agreed: row.get(6)?,
        prepared: row.get(7)?,
        chat_deleted: row.get(8)?,
    })
}

pub fn outgoing(db: &Connection) -> Result<Vec<Outgoing>, DbError> {
    let mut statement = db.prepare(&format!("{OUTGOING} ORDER BY created_at,chat_id"))?;
    let rows = statement.query_map([], read)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn of_chat(db: &Connection, chat: &str) -> Result<Option<Outgoing>, DbError> {
    let sql = format!("{OUTGOING} WHERE chat_id=?1");
    Ok(db.query_row(&sql, [chat], read).optional()?)
}

/// Replaces a record Cloud never saw. False when an offer is already open.
pub fn keep(db: &Connection, record: &Outgoing) -> Result<bool, DbError> {
    let kept = db.execute(
        "INSERT INTO outgoing_handoffs
            (chat_id,project_id,owner_id,recipient_id,fingerprint,created_at,agreed)
         VALUES (?1,?2,?3,?4,?5,?6,?7)
         ON CONFLICT(chat_id) DO UPDATE SET project_id=excluded.project_id,
            owner_id=excluded.owner_id, recipient_id=excluded.recipient_id,
            fingerprint=excluded.fingerprint, created_at=excluded.created_at,
            agreed=excluded.agreed, prepared_at=NULL
         WHERE offer_id IS NULL",
        params![
            record.chat_id,
            record.project_id,
            record.owner_id,
            record.recipient_id,
            record.fingerprint,
            now_iso8601(),
            record.agreed
        ],
    )?;
    Ok(kept == 1)
}

/// Ties the record to Cloud's offer. False when it belongs to another one.
pub fn sent(db: &Connection, chat: &str, offer: &str) -> Result<bool, DbError> {
    Ok(db.execute(
        "UPDATE outgoing_handoffs SET offer_id=?2
         WHERE chat_id=?1 AND (offer_id IS NULL OR offer_id=?2)",
        [chat, offer],
    )? == 1)
}

/// The copy of an accepted chat is final from here on. False when the offer ended meanwhile.
pub fn prepare(
    db: &Connection,
    chat: &str,
    offer: &str,
    fingerprint: &str,
    agreed: &str,
) -> Result<bool, DbError> {
    Ok(db.execute(
        "UPDATE outgoing_handoffs SET fingerprint=?3,agreed=?4,prepared_at=?5
         WHERE chat_id=?1 AND offer_id=?2",
        params![chat, offer, fingerprint, agreed, now_iso8601()],
    )? == 1)
}

/// Whether the chat rests because its copy is on its way to another member.
pub fn is_prepared(db: &Connection, chat: &str) -> Result<bool, DbError> {
    let sql = "SELECT 1 FROM outgoing_handoffs WHERE chat_id=?1 AND prepared_at IS NOT NULL";
    Ok(db.prepare_cached(sql)?.exists([chat])?)
}

pub fn release(db: &Connection, chat: &str, offer: Option<&str>) -> Result<bool, DbError> {
    Ok(db.execute(
        "DELETE FROM outgoing_handoffs WHERE chat_id=?1 AND offer_id IS ?2",
        params![chat, offer],
    )? == 1)
}

/// Freezes the original for good and forgets the offer, in one step.
pub fn complete(db: &Connection, chat: &str, link: &SourceMove) -> Result<(), DbError> {
    let tx = db.unchecked_transaction()?;
    if branch_sources::active(&tx, chat)? {
        return Err(DbError::Invalid(
            "This session is still being shared.".into(),
        ));
    }
    session_moves::commit(&tx, chat, link)?;
    release(&tx, chat, Some(&link.move_id))?;
    tx.commit()?;
    Ok(())
}

pub fn incoming(db: &Connection) -> Result<Vec<Incoming>, DbError> {
    let mut statement = db.prepare(
        "SELECT offer_id,offer_project_id,project_id,move_id,fingerprint,
                json_extract(payload,'$.title'),json_extract(payload,'$.adapter_id'),offer_completed
         FROM continuations WHERE offer_id IS NOT NULL AND chat_id IS NULL
         ORDER BY created_at,offer_id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(Incoming {
            offer_id: row.get(0)?,
            project_id: row.get(1)?,
            local_project_id: row.get(2)?,
            move_id: row.get(3)?,
            fingerprint: row.get(4)?,
            title: row.get(5)?,
            adapter_id: row.get(6)?,
            completed: row.get(7)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// The local project and move that hold this offer's copy, also once it is a chat.
pub fn destination(db: &Connection, offer: &str) -> Result<Option<(String, String)>, DbError> {
    let sql = "SELECT project_id,move_id FROM continuations WHERE offer_id=?1";
    let found = db.query_row(sql, [offer], |row| Ok((row.get(0)?, row.get(1)?)));
    Ok(found.optional()?)
}

/// Cloud says the offer is completed before a client opens the copy. Remembering
/// it lets the recipient finish even after leaving the project.
pub fn completed(db: &Connection, project: &str, move_id: &str) -> Result<(), DbError> {
    db.execute(
        "UPDATE continuations SET offer_completed=1
         WHERE project_id=?1 AND move_id=?2 AND offer_id IS NOT NULL",
        [project, move_id],
    )?;
    Ok(())
}

#[cfg(test)]
#[path = "person_handoffs_tests.rs"]
mod tests;
