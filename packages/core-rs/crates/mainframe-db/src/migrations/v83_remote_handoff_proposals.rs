use crate::DbError;
use rusqlite::Connection;

/// Proposals for a specialist on another of the person's workers. This worker has no row for that bot.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS remote_handoff_proposals (
            id TEXT PRIMARY KEY,
            home_chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
            worker_id TEXT NOT NULL,
            worker_name TEXT NOT NULL,
            project_id TEXT NOT NULL,
            bot_id TEXT NOT NULL,
            name TEXT NOT NULL,
            question TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'declined')),
            remote_home_id TEXT,
            message_id TEXT,
            chat_id TEXT,
            created_at TEXT NOT NULL,
            decided_at TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_remote_handoff_proposals_pending
            ON remote_handoff_proposals(home_chat_id, worker_id, bot_id, question)
            WHERE status = 'pending';
        CREATE INDEX IF NOT EXISTS idx_remote_handoff_proposals_home
            ON remote_handoff_proposals(home_chat_id, created_at);",
    )?;
    Ok(())
}
