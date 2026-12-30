use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS project_handoff_proposals (
            id TEXT PRIMARY KEY,
            bot_id TEXT NOT NULL REFERENCES project_bots(id) ON DELETE CASCADE,
            home_chat_id TEXT NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
            question TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'declined')),
            created_at TEXT NOT NULL,
            decided_at TEXT
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_project_handoff_proposals_pending
            ON project_handoff_proposals(home_chat_id, bot_id, question) WHERE status = 'pending';
        CREATE INDEX IF NOT EXISTS idx_project_handoff_proposals_home
            ON project_handoff_proposals(home_chat_id, created_at);",
    )?;
    Ok(())
}
