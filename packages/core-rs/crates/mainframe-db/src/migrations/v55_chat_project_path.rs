use rusqlite::Connection;

use crate::DbError;
use crate::migrate::add_column_if_missing;
use crate::projects::EFFECTIVE_PATH_SQL;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    add_column_if_missing(
        db,
        "chats",
        "bound_project_path",
        "ALTER TABLE chats ADD COLUMN bound_project_path TEXT",
    )?;
    db.execute_batch(&format!(
        "UPDATE chats SET bound_project_path = (
            SELECT {EFFECTIVE_PATH_SQL} FROM projects WHERE projects.id = chats.project_id
         )
         WHERE bound_project_path IS NULL
           AND project_id IN (SELECT id FROM projects WHERE kind = 'named')
           AND (claude_session_id IS NOT NULL OR session_file_path IS NOT NULL
                OR pending_fork IS NOT NULL OR context_lost_at IS NOT NULL
                OR total_tokens_input > 0 OR total_tokens_output > 0
                OR EXISTS (SELECT 1 FROM chat_segments s
                           JOIN chat_native_sessions n ON n.id = s.native_session_ref
                           WHERE s.chat_id = chats.id AND
                             (s.turn_count > 0 OR n.native_session_id IS NOT NULL
                              OR n.session_file_path IS NOT NULL)));"
    ))?;
    Ok(())
}
