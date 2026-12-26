use crate::{DbError, migrate::add_column_if_missing};
use rusqlite::Connection;

// A title and even a native session can exist before the first prompt.
pub(crate) const HAS_MESSAGES: &str = "(total_tokens_input > 0 OR total_tokens_output > 0
    OR EXISTS (SELECT 1 FROM chat_segments s WHERE s.chat_id = chats.id
        AND (s.turn_count > 0 OR s.first_message_id IS NOT NULL OR s.last_message_id IS NOT NULL)))";

/// When a chat's first message started its task. A chat already under way
/// counts as started, so the upgrade moves no task.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    let ddl = "ALTER TABLE chats ADD COLUMN task_started_at TEXT";
    add_column_if_missing(db, "chats", "task_started_at", ddl)?;
    db.execute(
        &format!(
            "UPDATE chats SET task_started_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
             WHERE task_key IS NOT NULL AND {HAS_MESSAGES}"
        ),
        [],
    )?;
    Ok(())
}
