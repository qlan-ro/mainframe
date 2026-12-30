//! Private forks outlive their owner's access to the shared project.

use mainframe_types::chat::NO_PROJECT_ID;

use super::ChatsRepository;
use crate::DbError;
use crate::projects::EFFECTIVE_PATH_SQL;

/// A moved session is also an import, but it belongs to its project, not to a share.
const FORKS: &str = "SELECT chat_id FROM chat_imports WHERE request_id NOT LIKE 'move:%'";

impl ChatsRepository {
    /// Moves the project's private forks and their side chats to "No project". Each keeps the
    /// folder it runs in. A repeat finds nothing left to move.
    pub fn release_private_forks(&self, project_id: &str) -> Result<Vec<String>, DbError> {
        let tx = self.db.unchecked_transaction()?;
        let released = tx
            .prepare(&format!(
                "UPDATE chats SET project_id = ?2, bound_project_path = COALESCE(bound_project_path,
                   (SELECT {EFFECTIVE_PATH_SQL} FROM projects WHERE projects.id = ?1))
                 WHERE project_id = ?1 AND (id IN ({FORKS})
                   OR (temporary = 1 AND parent_chat_id IN ({FORKS})))
                 RETURNING id"
            ))?
            .query_map([project_id, NO_PROJECT_ID], |row| row.get(0))?
            .collect::<Result<_, _>>()?;
        tx.commit()?;
        Ok(released)
    }
}
