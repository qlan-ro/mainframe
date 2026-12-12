//! Migration 43: rows that belong to a chat.
//!
//! Every column a foreign key cascades through gets an index, so deleting a
//! chat and reading its handoffs or idle-compaction history stop scanning the
//! whole table. `delegated_tasks` predates foreign keys on `chats`, and SQLite
//! cannot add one in place, so a trigger removes a deleted chat's tasks and
//! the rows earlier deletes left behind are pruned.

use rusqlite::Connection;

use crate::DbError;

const SQL: &str = "
CREATE INDEX IF NOT EXISTS idx_chat_handoffs_chat ON chat_handoffs(chat_id);
CREATE INDEX IF NOT EXISTS idx_chat_handoffs_target ON chat_handoffs(target_segment_id);
CREATE INDEX IF NOT EXISTS idx_chat_segments_native ON chat_segments(native_session_ref);
CREATE INDEX IF NOT EXISTS idx_idle_compaction_commands_chat ON idle_compaction_commands(chat_id);
CREATE INDEX IF NOT EXISTS idx_idle_compaction_queue_chat ON idle_compaction_queue(chat_id);
CREATE INDEX IF NOT EXISTS idx_idle_compaction_provenance_chat ON idle_compaction_provenance(chat_id);

CREATE TRIGGER IF NOT EXISTS trg_chats_delete_delegated_tasks AFTER DELETE ON chats
BEGIN
  DELETE FROM delegated_tasks WHERE parent_chat_id = old.id OR child_chat_id = old.id;
END;

DELETE FROM delegated_tasks
WHERE NOT EXISTS (SELECT 1 FROM chats WHERE chats.id = delegated_tasks.parent_chat_id)
   OR NOT EXISTS (SELECT 1 FROM chats WHERE chats.id = delegated_tasks.child_chat_id);
";

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(SQL)?;
    Ok(())
}
