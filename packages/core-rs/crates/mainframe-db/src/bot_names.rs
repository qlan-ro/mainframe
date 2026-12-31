//! Which names a bot can take, so a mention never means two bots.

use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::COORDINATOR_NAME;
use rusqlite::{OptionalExtension, params};

use crate::DbError;
use crate::project_bots::{NameHolder, ProjectBotsRepository};

impl ProjectBotsRepository {
    /// Whether a bot without a project, other than `own`, is called `name`.
    pub(crate) fn named_without_project(
        &self,
        name: &str,
        own: Option<&str>,
    ) -> Result<bool, DbError> {
        Ok(self.connection().query_row(
            "SELECT EXISTS (SELECT 1 FROM project_bots WHERE project_id = ?1 AND coordinator = 0 \
             AND removed_at IS NULL AND name = ?2 COLLATE NOCASE AND id IS NOT ?3)",
            params![NO_PROJECT_ID, name, own],
            |row| row.get(0),
        )?)
    }

    /// Who already holds the `name` a bot of `project_id` asks for. A bot
    /// without a project needs a name no project bot uses, and the other way
    /// round. `own` is the bot being renamed.
    pub(crate) fn name_holder(
        &self,
        name: &str,
        project_id: &str,
        own: Option<&str>,
    ) -> Result<Option<NameHolder>, DbError> {
        if self.named_without_project(name, own)? {
            return Ok(Some(NameHolder::NoProject));
        }
        if project_id != NO_PROJECT_ID {
            return Ok(None);
        }
        if name.eq_ignore_ascii_case(COORDINATOR_NAME) {
            return Ok(Some(NameHolder::Coordinator));
        }
        let project: Option<String> = self
            .connection()
            .query_row(
                "SELECT p.name FROM project_bots b JOIN projects p ON p.id = b.project_id \
                 WHERE b.project_id <> ?1 AND b.removed_at IS NULL \
                 AND b.name = ?2 COLLATE NOCASE ORDER BY b.created_at LIMIT 1",
                params![NO_PROJECT_ID, name],
                |row| row.get(0),
            )
            .optional()?;
        Ok(project.map(NameHolder::Project))
    }
}
