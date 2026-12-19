use crate::{DbError, migrate::add_column_if_missing};
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    for column in ["home_chat_id", "bot_name", "draft_ref", "accepted_at"] {
        add_column_if_missing(
            db,
            "project_bot_consults",
            column,
            &format!("ALTER TABLE project_bot_consults ADD COLUMN {column} TEXT"),
        )?;
    }
    db.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_project_bot_consults_home
            ON project_bot_consults(home_chat_id, created_at);
         CREATE TABLE IF NOT EXISTS project_consult_origin (
             singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
             id TEXT NOT NULL
         );
         INSERT OR IGNORE INTO project_consult_origin VALUES (1, lower(hex(randomblob(16))));",
    )?;
    Ok(())
}
