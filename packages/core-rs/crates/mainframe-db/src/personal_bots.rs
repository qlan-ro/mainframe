//! `personal_bots` (migration 69): the owner's personal specialists. Each
//! regular project lists one through its own `project_bots` row, so its direct
//! conversation, consults and handoffs stay in that project.

use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::{COORDINATOR_NAME, NewProjectBot};
use mainframe_types::time::now_iso8601;
use rusqlite::{OptionalExtension, params};

use crate::DbError;
use crate::project_bots::{NameHolder, ProjectBotsRepository};

impl ProjectBotsRepository {
    /// Who already holds `name`. A personal specialist needs a name no
    /// project bot uses; a project bot needs one no personal specialist uses.
    /// `own` is the personal definition being renamed.
    pub(crate) fn name_holder(
        &self,
        name: &str,
        personal: bool,
        own: Option<&str>,
    ) -> Result<Option<NameHolder>, DbError> {
        let db = self.connection();
        let taken: bool = db.query_row(
            "SELECT EXISTS (SELECT 1 FROM personal_bots WHERE name = ?1 COLLATE NOCASE \
             AND removed_at IS NULL AND id IS NOT ?2)",
            params![name, own],
            |row| row.get(0),
        )?;
        if taken {
            return Ok(Some(NameHolder::Personal));
        }
        if !personal {
            return Ok(None);
        }
        if name.eq_ignore_ascii_case(COORDINATOR_NAME) {
            return Ok(Some(NameHolder::Coordinator));
        }
        let project: Option<String> = db
            .query_row(
                "SELECT p.name FROM project_bots b JOIN projects p ON p.id = b.project_id \
                 WHERE b.project_id <> ?1 AND b.personal_id IS NULL AND b.removed_at IS NULL \
                 AND b.name = ?2 COLLATE NOCASE ORDER BY b.created_at LIMIT 1",
                params![NO_PROJECT_ID, name],
                |row| row.get(0),
            )
            .optional()?;
        Ok(project.map(NameHolder::Project))
    }

    /// Stores the definition every project's row copies; returns its id.
    pub(crate) fn define_personal(&self, bot: &NewProjectBot) -> Result<String, DbError> {
        let id = nanoid::nanoid!();
        self.connection().execute(
            "INSERT INTO personal_bots (id, name, instructions, skills, delegation, adapter_id, \
             model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                id,
                bot.name,
                bot.instructions,
                serde_json::to_string(&bot.skills)?,
                bot.delegation.as_str(),
                bot.adapter_id,
                bot.model,
                now_iso8601()
            ],
        )?;
        Ok(id)
    }

    /// Adds this project's row for each personal specialist it lacks. A
    /// project bot already holding the name keeps it, and the specialist is
    /// not listed there.
    pub(crate) fn list_personal(&self, project_id: &str) -> Result<(), DbError> {
        let db = self.connection();
        let mut missing = db.prepare(
            "SELECT p.id, p.name, p.instructions, p.skills, p.delegation, p.adapter_id, p.model, \
             p.created_at, p.memory FROM personal_bots p WHERE p.removed_at IS NULL \
             AND NOT EXISTS (SELECT 1 FROM project_bots b \
             WHERE b.project_id = ?1 AND (b.personal_id = p.id \
             OR (b.personal_id IS NULL AND b.removed_at IS NULL AND b.name = p.name COLLATE NOCASE)))",
        )?;
        let rows = missing
            .query_map([project_id], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, Option<String>>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, String>(8)?,
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (personal, name, instructions, skills, delegation, adapter, model, created, memory) in
            rows
        {
            db.execute(
                "INSERT INTO project_bots (id, project_id, name, instructions, skills, delegation, \
                 adapter_id, model, personal_id, created_at, memory) \
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                params![
                    nanoid::nanoid!(),
                    project_id,
                    name,
                    instructions,
                    skills,
                    delegation,
                    adapter,
                    model,
                    personal,
                    created,
                    memory
                ],
            )?;
        }
        Ok(())
    }
}
