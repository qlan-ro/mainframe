//! `personal_bots` (migration 69): the owner's personal specialists. Each
//! regular project lists one through its own `project_bots` row, so its direct
//! conversation, consults and handoffs stay in that project.

use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::{BotSettings, COORDINATOR_NAME, NewProjectBot};
use mainframe_types::time::now_iso8601;
use rusqlite::{OptionalExtension, params};

use crate::DbError;
use crate::project_bots::{NameHolder, ProjectBotsRepository};

impl ProjectBotsRepository {
    /// Who already holds `bot.name`. A personal specialist needs a name no
    /// project bot uses; a project bot needs one no personal specialist uses.
    pub(crate) fn name_holder(&self, bot: &NewProjectBot) -> Result<Option<NameHolder>, DbError> {
        let db = self.connection();
        let personal: bool = db.query_row(
            "SELECT EXISTS (SELECT 1 FROM personal_bots WHERE name = ?1 COLLATE NOCASE)",
            [&bot.name],
            |row| row.get(0),
        )?;
        if personal {
            return Ok(Some(NameHolder::Personal));
        }
        if !bot.personal {
            return Ok(None);
        }
        if bot.name.eq_ignore_ascii_case(COORDINATOR_NAME) {
            return Ok(Some(NameHolder::Coordinator));
        }
        let project: Option<String> = db
            .query_row(
                "SELECT p.name FROM project_bots b JOIN projects p ON p.id = b.project_id \
                 WHERE b.project_id <> ?1 AND b.personal_id IS NULL \
                 AND b.name = ?2 COLLATE NOCASE ORDER BY b.created_at LIMIT 1",
                params![NO_PROJECT_ID, bot.name],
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
             p.created_at FROM personal_bots p WHERE NOT EXISTS (SELECT 1 FROM project_bots b \
             WHERE b.project_id = ?1 AND (b.personal_id = p.id \
             OR (b.personal_id IS NULL AND b.name = p.name COLLATE NOCASE)))",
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
                ))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (personal, name, instructions, skills, delegation, adapter, model, created) in rows {
            db.execute(
                "INSERT INTO project_bots (id, project_id, name, instructions, skills, delegation, \
                 adapter_id, model, personal_id, created_at) \
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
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
                    created
                ],
            )?;
        }
        Ok(())
    }

    /// Saves `next` on the personal definition and every project's row when the
    /// definition still holds `previous`; the number of definitions changed.
    pub(crate) fn save_personal_settings(
        &self,
        personal_id: &str,
        previous: &BotSettings,
        next: &BotSettings,
    ) -> Result<usize, DbError> {
        let db = self.connection();
        let changed = db.execute(
            "UPDATE personal_bots SET instructions = ?4, delegation = ?5
             WHERE id = ?1 AND instructions = ?2 AND delegation = ?3",
            params![
                personal_id,
                previous.instructions,
                previous.delegation.as_str(),
                next.instructions,
                next.delegation.as_str()
            ],
        )?;
        if changed == 1 {
            db.execute(
                "UPDATE project_bots SET instructions = ?2, delegation = ?3 WHERE personal_id = ?1",
                params![personal_id, next.instructions, next.delegation.as_str()],
            )?;
        }
        Ok(changed)
    }
}
