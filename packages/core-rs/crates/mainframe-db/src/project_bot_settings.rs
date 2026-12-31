//! What a member edits on a private bot, saved only over the values they last
//! read. A personal specialist's edits reach every project that lists it.

use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::{
    BotDelegation, BotEdit, BotEditUpdate, DelegationUpdate, ProjectBot,
};
use rusqlite::{OptionalExtension, params};

use crate::DbError;
use crate::project_bots::{NameHolder, ProjectBotsRepository};

/// The result of saving a bot's settings over the ones last read.
pub enum BotSettingsSave {
    Saved(ProjectBot),
    Stale(ProjectBot),
    NameTaken {
        name: String,
        holder: NameHolder,
    },
    /// No active bot with that id in the project takes this edit.
    Missing,
}

impl ProjectBotsRepository {
    /// The personal definition behind a project's row, if it has one.
    pub(crate) fn personal_id(&self, bot_id: &str) -> Result<Option<String>, DbError> {
        Ok(self
            .connection()
            .query_row(
                "SELECT personal_id FROM project_bots WHERE id = ?",
                [bot_id],
                |row| row.get(0),
            )
            .optional()?
            .flatten())
    }

    /// Saves a bot's name, instructions, skills and memory together.
    pub fn save_bot_edit(
        &self,
        project_id: &str,
        bot_id: &str,
        update: &BotEditUpdate,
    ) -> Result<BotSettingsSave, DbError> {
        let tx = self.connection().unchecked_transaction()?;
        let bot = self.get(project_id, bot_id)?;
        let Some(bot) = bot.filter(|b| b.removed_at.is_none()) else {
            return Ok(BotSettingsSave::Missing);
        };
        let stored = BotEdit {
            name: bot.name.clone(),
            instructions: bot.instructions.clone(),
            skills: bot.skills.clone(),
            memory: bot.memory.clone(),
        };
        if stored != update.previous {
            return Ok(BotSettingsSave::Stale(bot));
        }
        let next = &update.next;
        if next.name != bot.name {
            let own = self.personal_id(bot_id)?;
            if let Some(holder) = self.name_holder(&next.name, bot.personal, own.as_deref())? {
                let name = next.name.clone();
                return Ok(BotSettingsSave::NameTaken { name, holder });
            }
        }
        self.write(
            bot_id,
            "name = ?2, instructions = ?3, skills = ?4, memory = ?5",
            &[
                &next.name,
                &next.instructions,
                &serde_json::to_string(&next.skills)?,
                &next.memory,
            ],
        )?;
        tx.commit()?;
        self.saved(project_id, bot_id)
    }

    /// Runs `SET {columns}` on the bot, or on its personal definition and
    /// every project's row of it. `values` fill the columns from `?2` on.
    fn write(
        &self,
        bot_id: &str,
        columns: &str,
        values: &[&dyn rusqlite::ToSql],
    ) -> Result<(), DbError> {
        let personal = self.personal_id(bot_id)?;
        let rows: &[(&str, &str)] = match personal {
            Some(_) => &[("personal_bots", "id"), ("project_bots", "personal_id")],
            None => &[("project_bots", "id")],
        };
        let id = personal.as_deref().unwrap_or(bot_id);
        let mut bound: Vec<&dyn rusqlite::ToSql> = vec![&id];
        bound.extend_from_slice(values);
        for (table, key) in rows {
            self.connection().execute(
                &format!("UPDATE {table} SET {columns} WHERE {key} = ?1"),
                &bound[..],
            )?;
        }
        Ok(())
    }

    /// The bot's own conversations, a personal one's in every project, that still carry `name`.
    pub fn conversations_named(&self, bot_id: &str, name: &str) -> Result<Vec<String>, DbError> {
        let mut stmt = self.connection().prepare(
            "SELECT c.id FROM project_bots b JOIN chats c ON c.id = b.chat_id \
             WHERE (b.id = ?1 OR b.personal_id = (SELECT personal_id FROM project_bots \
             WHERE id = ?1)) AND c.title = ?2",
        )?;
        let rows = stmt.query_map([bot_id, name], |row| row.get(0))?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// The bot whose own conversation `chat_id` is, with its project: `northwind / Coordinator`.
    /// Home is no project, so its assistant has only its own name.
    pub fn placed_name(&self, chat_id: &str) -> Result<Option<String>, DbError> {
        let name = self.connection().query_row(
            "SELECT COALESCE(NULLIF(p.name, '') || ' / ', '') || b.name FROM project_bots b \
             LEFT JOIN projects p ON p.id = b.project_id AND p.id <> ?2 WHERE b.chat_id = ?1",
            [chat_id, NO_PROJECT_ID],
            |row| row.get(0),
        );
        Ok(name.optional()?)
    }

    fn saved(&self, project_id: &str, bot_id: &str) -> Result<BotSettingsSave, DbError> {
        Ok(match self.get(project_id, bot_id)? {
            Some(bot) => BotSettingsSave::Saved(bot),
            None => BotSettingsSave::Missing,
        })
    }

    /// The project's one delegation setting, which its coordinator holds.
    pub fn delegation(&self, project_id: &str) -> Result<BotDelegation, DbError> {
        Ok(self.coordinator(project_id)?.delegation)
    }

    pub fn save_delegation(
        &self,
        project_id: &str,
        update: DelegationUpdate,
    ) -> Result<BotSettingsSave, DbError> {
        let coordinator = self.coordinator(project_id)?;
        if coordinator.delegation != update.previous {
            return Ok(BotSettingsSave::Stale(coordinator));
        }
        self.connection().execute(
            "UPDATE project_bots SET delegation = ?2 WHERE id = ?1",
            params![coordinator.id, update.next.as_str()],
        )?;
        self.saved(project_id, &coordinator.id)
    }
}
