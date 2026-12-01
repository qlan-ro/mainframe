//! `html_previews` (migration 38): HTML documents agents published with
//! `html_render`, one immutable row each, bound to the chat and the provider
//! tool call that published it. Deleting a chat deletes its previews.

use rusqlite::Connection;

use crate::DbError;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS html_previews (
            id         TEXT PRIMARY KEY,
            chat_id    TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
            tool_call_id TEXT NOT NULL,
            title      TEXT,
            html       TEXT NOT NULL,
            bytes      INTEGER NOT NULL,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_html_previews_chat ON html_previews(chat_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_html_previews_call
            ON html_previews(chat_id, tool_call_id);",
    )?;
    Ok(())
}
