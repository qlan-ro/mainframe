//! Migration 115: a project's coordinator is called Coordinator, no longer Atlas.

use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::COORDINATOR_NAME;
use rusqlite::Connection;

use crate::DbError;

/// A coordinator keeps its old name where a specialist already has the new one.
const STILL_ATLAS: &str = "b.coordinator = 1 AND b.name = 'Atlas' AND b.project_id <> ?2
     AND NOT EXISTS (SELECT 1 FROM project_bots s WHERE s.project_id = b.project_id
         AND s.coordinator = 0 AND s.removed_at IS NULL AND s.name = ?1 COLLATE NOCASE)
     AND NOT EXISTS (SELECT 1 FROM personal_bots p
         WHERE p.removed_at IS NULL AND p.name = ?1 COLLATE NOCASE)";

/// A chat follows its bot's name until the person gives it a title.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    for sql in [
        format!(
            "UPDATE chats SET title = ?1 WHERE title = 'Atlas'
             AND id IN (SELECT b.chat_id FROM project_bots b WHERE {STILL_ATLAS})"
        ),
        format!("UPDATE project_bots AS b SET name = ?1 WHERE {STILL_ATLAS}"),
    ] {
        db.execute(&sql, [COORDINATOR_NAME, NO_PROJECT_ID])?;
    }
    Ok(())
}
