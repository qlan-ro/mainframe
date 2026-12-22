//! A shared specialist's conversations on its project worker (migration 60):
//! one direct thread per membership, a separate chat per consult, and the
//! bot definition its turns read. Session ids never reveal chat ids.

use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::DbError;
use crate::project_bots::LIVE_CHAT;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SharedKind {
    Direct,
    Consult,
}

impl SharedKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Direct => "direct",
            Self::Consult => "consult",
        }
    }

    fn parse(text: &str) -> Self {
        if text == "direct" {
            Self::Direct
        } else {
            Self::Consult
        }
    }
}

/// The definition and team context a shared bot's next turns read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharedBotDefinition {
    pub bot_id: String,
    pub name: String,
    pub instructions: String,
    pub project_instructions: String,
    pub knowledge: Vec<String>,
    /// Skill names only, never paths or contents.
    pub skills: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedSession {
    pub id: String,
    pub membership_id: String,
    pub kind: SharedKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub updated_at: String,
}

/// A member's request to the bot, after its reservation.
pub struct SharedRequest<'a> {
    pub bot_id: &'a str,
    pub membership_id: &'a str,
    pub request_id: &'a str,
    pub kind: SharedKind,
    pub question: &'a str,
}

#[derive(Debug, PartialEq, Eq)]
pub enum SharedReservation {
    Reserved {
        session_id: String,
        chat_id: Option<String>,
    },
    Accepted {
        session_id: String,
    },
    Conflict,
    Closed,
}

fn live(db: &Connection, chat_id: &str) -> rusqlite::Result<bool> {
    db.query_row(&format!("SELECT {LIVE_CHAT}"), [chat_id], |row| row.get(0))
}

fn session_chat(db: &Connection, id: &str) -> rusqlite::Result<Option<String>> {
    db.query_row(
        "SELECT chat_id FROM shared_bot_sessions WHERE id = ?",
        [id],
        |row| row.get(0),
    )
}

/// The member's open direct thread, retiring one whose chat is gone.
fn open_direct(db: &Connection, request: &SharedRequest<'_>) -> rusqlite::Result<Option<String>> {
    let found: Option<(String, Option<String>)> = db
        .query_row(
            "SELECT id, chat_id FROM shared_bot_sessions WHERE bot_id = ? AND membership_id = ?
             AND kind = 'direct' AND retired = 0",
            [request.bot_id, request.membership_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((id, chat)) = found else {
        return Ok(None);
    };
    if chat.as_deref().map(|c| live(db, c)).transpose()? == Some(false) {
        db.execute(
            "UPDATE shared_bot_sessions SET retired = 1 WHERE id = ?",
            [&id],
        )?;
        return Ok(None);
    }
    Ok(Some(id))
}

fn existing(
    db: &Connection,
    request: &SharedRequest<'_>,
) -> rusqlite::Result<Option<SharedReservation>> {
    let found: Option<(bool, String, bool)> = db
        .query_row(
            "SELECT kind = ?4 AND question = ?5, session_id, accepted_at IS NOT NULL
             FROM shared_bot_requests WHERE bot_id = ?1 AND membership_id = ?2 AND request_id = ?3",
            params![
                request.bot_id,
                request.membership_id,
                request.request_id,
                request.kind.as_str(),
                request.question
            ],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    let Some((matches, session_id, accepted)) = found else {
        return Ok(None);
    };
    if !matches {
        return Ok(Some(SharedReservation::Conflict));
    }
    let chat_id = session_chat(db, &session_id)?;
    if chat_id.as_deref().map(|c| live(db, c)).transpose()? == Some(false) {
        return Ok(Some(SharedReservation::Closed));
    }
    Ok(Some(if accepted {
        SharedReservation::Accepted { session_id }
    } else {
        SharedReservation::Reserved {
            session_id,
            chat_id,
        }
    }))
}

/// Records `request` once. A retry with the same id finds its first session;
/// `new_id` names a session this request has to open.
pub fn reserve(
    db: &Connection,
    request: &SharedRequest<'_>,
    new_id: &str,
) -> Result<SharedReservation, DbError> {
    let tx = db.unchecked_transaction()?;
    if let Some(found) = existing(&tx, request)? {
        return Ok(found);
    }
    let direct = match request.kind {
        SharedKind::Direct => open_direct(&tx, request)?,
        SharedKind::Consult => None,
    };
    let session_id = match direct {
        Some(id) => id,
        None => {
            let now = now_iso8601();
            tx.execute(
                "INSERT INTO shared_bot_sessions
                 (id, bot_id, membership_id, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                params![new_id, request.bot_id, request.membership_id, request.kind.as_str(), now, now],
            )?;
            new_id.to_owned()
        }
    };
    tx.execute(
        "INSERT INTO shared_bot_requests
         (bot_id, membership_id, request_id, kind, question, session_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
        params![
            request.bot_id,
            request.membership_id,
            request.request_id,
            request.kind.as_str(),
            request.question,
            session_id,
            now_iso8601()
        ],
    )?;
    let chat_id = session_chat(&tx, &session_id)?;
    tx.commit()?;
    Ok(SharedReservation::Reserved {
        session_id,
        chat_id,
    })
}

pub fn bind_chat(db: &Connection, session_id: &str, chat_id: &str) -> Result<(), DbError> {
    let changed = db.execute(
        "UPDATE shared_bot_sessions SET chat_id = ?2 WHERE id = ?1 AND chat_id IS NULL",
        [session_id, chat_id],
    )?;
    if changed != 1 {
        return Err(DbError::Invalid(
            "This conversation is no longer available.".into(),
        ));
    }
    Ok(())
}

pub fn accept(
    db: &Connection,
    bot_id: &str,
    membership_id: &str,
    request_id: &str,
) -> Result<(), DbError> {
    let now = now_iso8601();
    db.execute(
        "UPDATE shared_bot_sessions SET updated_at = ?4 WHERE id = (SELECT session_id
         FROM shared_bot_requests WHERE bot_id = ?1 AND membership_id = ?2 AND request_id = ?3
         AND accepted_at IS NULL)",
        params![bot_id, membership_id, request_id, now],
    )?;
    db.execute(
        "UPDATE shared_bot_requests SET accepted_at = ?4
         WHERE bot_id = ?1 AND membership_id = ?2 AND request_id = ?3 AND accepted_at IS NULL",
        params![bot_id, membership_id, request_id, now],
    )?;
    Ok(())
}

#[path = "shared_bots_reads.rs"]
mod reads;
pub use reads::{save_definition, session, sessions, turn_instructions};
