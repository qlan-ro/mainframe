use mainframe_types::recent_folder::RecentFolder;

use super::ChatsRepository;
use crate::DbError;

impl ChatsRepository {
    /// The project folders the newest chats belong to, each once.
    pub fn recent_folders(&self, limit: usize) -> Result<Vec<RecentFolder>, DbError> {
        let mut statement = self.db.prepare(
            "SELECT COALESCE(chats.bound_project_path, projects.path) AS folder,
                    MAX(chats.updated_at) AS used
             FROM chats JOIN projects ON projects.id = chats.project_id
             WHERE chats.deleted_at IS NULL
             GROUP BY folder ORDER BY used DESC LIMIT ?",
        )?;
        let rows = statement.query_map([limit], |row| {
            Ok(RecentFolder {
                path: row.get(0)?,
                last_used_at: row.get(1)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}
