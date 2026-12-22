use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS project_bot_settings (
        project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL DEFAULT 0,
        project_instructions TEXT NOT NULL DEFAULT '',
        my_instructions TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS project_bots (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        coordinator INTEGER NOT NULL DEFAULT 0,
        instructions TEXT NOT NULL DEFAULT '',
        skills TEXT NOT NULL DEFAULT '[]',
        delegation TEXT NOT NULL DEFAULT 'ask' CHECK (delegation IN ('ask', 'manual')),
        adapter_id TEXT,
        model TEXT,
        chat_id TEXT REFERENCES chats(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_project_bots_coordinator
        ON project_bots(project_id) WHERE coordinator = 1;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_project_bots_chat ON project_bots(chat_id);
    CREATE INDEX IF NOT EXISTS idx_project_bots_project ON project_bots(project_id, created_at);
    CREATE TABLE IF NOT EXISTS project_bot_consults (
        bot_id TEXT NOT NULL REFERENCES project_bots(id) ON DELETE CASCADE,
        request_id TEXT NOT NULL,
        question TEXT NOT NULL,
        chat_id TEXT REFERENCES chats(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (bot_id, request_id)
    );
    CREATE INDEX IF NOT EXISTS idx_project_bot_consults_chat ON project_bot_consults(chat_id);",
    )?;
    Ok(())
}
