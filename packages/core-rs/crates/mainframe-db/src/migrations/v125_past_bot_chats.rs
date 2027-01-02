//! Migration 125: the conversations a bot had before its current one. Without them, one that was
//! archived and brought back would count as nobody's after the bot is removed. Also the chats a
//! removed bot started that outlive the project or chat they came from.

use rusqlite::Connection;

use crate::DbError;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS project_bot_past_chats (
             chat_id TEXT NOT NULL,
             bot_id TEXT NOT NULL REFERENCES project_bots(id) ON DELETE CASCADE,
             PRIMARY KEY (chat_id, bot_id)
         );
         CREATE TABLE IF NOT EXISTS removed_bot_chats (
             chat_id TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
             removed_at TEXT NOT NULL
         );
         CREATE TRIGGER IF NOT EXISTS project_bot_left_chat AFTER UPDATE OF chat_id ON project_bots
         WHEN OLD.chat_id IS NOT NULL AND NEW.chat_id IS NOT OLD.chat_id
         BEGIN
            INSERT OR IGNORE INTO project_bot_past_chats (chat_id, bot_id)
            VALUES (OLD.chat_id, OLD.id);
         END;",
    )?;
    Ok(())
}
