use crate::DbError;
use rusqlite::Connection;

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS retired_triggers (
        automation_id TEXT NOT NULL REFERENCES automations(id) ON DELETE CASCADE,
        trigger_dedup_key TEXT NOT NULL, PRIMARY KEY (automation_id,trigger_dedup_key)
    );
    CREATE INDEX IF NOT EXISTS idx_chats_recent ON chats(updated_at) WHERE deleted_at IS NULL
      AND status <> 'archived' AND pinned=0 AND automation_run_id IS NULL;
    CREATE INDEX IF NOT EXISTS idx_interactions_run ON automation_interactions(run_id);",
    )?;
    Ok(())
}
