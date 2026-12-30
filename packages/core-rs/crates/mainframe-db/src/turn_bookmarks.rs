use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::DbError;

pub const MAX_EXCERPT_CHARS: usize = 180;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatBookmark {
    pub chat_id: String,
    #[serde(flatten)]
    pub bookmark: Bookmark,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub message_id: String,
    pub excerpt: String,
    pub turn_time: i64,
}

pub fn list(db: &Connection, chat_id: &str) -> Result<Vec<Bookmark>, DbError> {
    let mut statement = db.prepare(
        "SELECT message_id, excerpt, turn_time FROM turn_bookmarks
         WHERE chat_id = ?1 ORDER BY turn_time DESC, message_id",
    )?;
    let rows = statement.query_map([chat_id], |row| read(row, 0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// Those of every chat, the newest turn first.
pub fn list_all(db: &Connection) -> Result<Vec<ChatBookmark>, DbError> {
    let mut statement = db.prepare(
        "SELECT chat_id, message_id, excerpt, turn_time FROM turn_bookmarks
         ORDER BY turn_time DESC, chat_id, message_id",
    )?;
    let rows = statement.query_map([], |row| {
        Ok(ChatBookmark {
            chat_id: row.get(0)?,
            bookmark: read(row, 1)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

fn read(row: &rusqlite::Row<'_>, first: usize) -> rusqlite::Result<Bookmark> {
    Ok(Bookmark {
        message_id: row.get(first)?,
        excerpt: row.get(first + 1)?,
        turn_time: row.get(first + 2)?,
    })
}

pub fn insert(db: &Connection, chat_id: &str, bookmark: Bookmark) -> Result<usize, DbError> {
    Ok(db.execute(
        "INSERT INTO turn_bookmarks (chat_id, message_id, excerpt, turn_time)
         VALUES (?1, ?2, ?3, ?4) ON CONFLICT (chat_id, message_id) DO NOTHING",
        params![
            chat_id,
            bookmark.message_id,
            bookmark.excerpt,
            bookmark.turn_time
        ],
    )?)
}

pub fn delete(db: &Connection, chat_id: &str, message_id: &str) -> Result<usize, DbError> {
    Ok(db.execute(
        "DELETE FROM turn_bookmarks WHERE chat_id = ?1 AND message_id = ?2",
        params![chat_id, message_id],
    )?)
}
