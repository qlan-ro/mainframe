use rusqlite::Connection;

use crate::DbError;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "WITH RECURSIVE run_chats(id, run_id) AS (
            SELECT id, automation_run_id FROM chats WHERE automation_run_id IS NOT NULL
            UNION ALL
            SELECT child.id, parent.run_id
            FROM run_chats parent JOIN chats child ON child.parent_chat_id = parent.id
            WHERE child.automation_run_id IS NULL AND child.created_by_chat_id = parent.id
        )
        UPDATE chats
        SET automation_run_id = run_chats.run_id
        FROM run_chats
        WHERE chats.id = run_chats.id AND chats.automation_run_id IS NULL;",
    )?;
    Ok(())
}
