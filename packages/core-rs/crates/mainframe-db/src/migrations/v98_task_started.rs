use crate::{DbError, migrate::add_column_if_missing};
use rusqlite::Connection;

/// Whether a `chats` row has had a message: messages live in the provider's
/// transcript, but the first one names the chat and starts a native session.
pub(crate) const HAS_MESSAGES: &str = "(claude_session_id IS NOT NULL
    OR COALESCE(title, '') <> '' OR context_lost_at IS NOT NULL
    OR EXISTS (SELECT 1 FROM chat_native_sessions n
        WHERE n.chat_id = chats.id AND n.native_session_id IS NOT NULL))";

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
