use mainframe_types::stopped::StoppedBy;
use mainframe_types::time::now_iso8601;

use super::ChatsRepository;
use crate::DbError;

const RESTARTED: &str = "Mainframe restarted while it worked.";

impl ChatsRepository {
    /// Marks every chat still `working` at boot as cut off by the restart at
    /// `at`. A temporary chat's record is gone, an automation restarts its own
    /// run and a delegated chat's parent hears of it, so those don't wait to be
    /// sent on. Returns the number of rows affected.
    pub fn reset_working_to_idle(&self, at: i64) -> Result<i64, DbError> {
        let stopped_by = serde_json::to_string(&StoppedBy::Restart { at })?;
        let changes = self.db.execute(
            "UPDATE chats SET process_state = 'idle', failed_at = ?1, unread_at = ?1, failure_reason = ?2,
                 stopped_by = CASE WHEN automation_run_id IS NULL AND temporary = 0
                     AND (parent_chat_id IS NULL OR parent_chat_id IS NOT created_by_chat_id)
                     THEN ?3 END
             WHERE process_state = 'working'",
            rusqlite::params![now_iso8601(), RESTARTED, stopped_by],
        )?;
        Ok(changes as i64)
    }

    /// Active chats a limit or a restart stopped, oldest first.
    pub fn stopped(&self) -> Result<Vec<String>, DbError> {
        let mut statement = self.db.prepare_cached(
            "SELECT id FROM chats WHERE stopped_by IS NOT NULL AND status = 'active'
             ORDER BY created_at",
        )?;
        let ids = statement.query_map([], |row| row.get(0))?;
        Ok(ids.collect::<Result<_, _>>()?)
    }
}
