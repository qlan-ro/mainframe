use crate::DbError;
use crate::migrate::has_column;
use rusqlite::Connection;

// Without the chat foreign key a hard-deleted chat leaves its ticket, so the worker can still end the share.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    if has_column(db, "branch_sources", "ended")? {
        return Ok(());
    }
    db.execute_batch(
        "CREATE TABLE branch_sources_v66 (
            source_id TEXT PRIMARY KEY,
            chat_id TEXT NOT NULL,
            title TEXT NOT NULL,
            endpoint TEXT NOT NULL,
            ticket TEXT NOT NULL,
            prefix TEXT NOT NULL,
            row_count INTEGER NOT NULL CHECK(row_count BETWEEN 1 AND 5000),
            ended INTEGER NOT NULL DEFAULT 0 CHECK(ended IN (0, 1))
         );
         INSERT INTO branch_sources_v66(source_id,chat_id,title,endpoint,ticket,prefix,row_count)
         SELECT source_id,chat_id,title,endpoint,ticket,prefix,row_count FROM branch_sources;
         DROP TABLE branch_sources;
         ALTER TABLE branch_sources_v66 RENAME TO branch_sources;
         CREATE INDEX branch_sources_chat ON branch_sources(chat_id);",
    )?;
    Ok(())
}
