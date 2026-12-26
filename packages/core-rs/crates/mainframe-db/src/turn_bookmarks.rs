use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::DbError;

pub const MAX_EXCERPT_CHARS: usize = 180;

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
    let rows = statement.query_map([chat_id], |row| {
        Ok(Bookmark {
            message_id: row.get(0)?,
            excerpt: row.get(1)?,
            turn_time: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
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
