//! `project_bots` (migration 54): each project's private bots, its
//! instructions, and the one direct conversation each bot keeps.

use std::rc::Rc;

use mainframe_types::bot_face::BotFace;
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::{BotDelegation, BotDirectory, NewProjectBot, ProjectBot};
use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::{DbError, SettingsRepository};

const SELECT: &str = "SELECT id, name, coordinator, instructions, skills, delegation, adapter_id, \
     model, chat_id, project_id, memory, removed_at, face FROM project_bots";
/// A chat a bot can keep using: stored, not deleted and not archived.
pub(crate) const LIVE_CHAT: &str = "EXISTS (SELECT 1 FROM chats c WHERE c.id = ?1 AND c.deleted_at IS NULL AND c.status <> 'archived')";

pub struct ProjectBotsRepository {
    db: Rc<Connection>,
}

/// The result of saving instructions against a revision.
pub enum InstructionsSave {
    Saved(BotDirectory),
    Stale,
}

/// The result of creating a bot whose name may already be in use.
pub enum BotCreate {
    Created(Box<ProjectBot>),
    NameTaken(NameHolder),
}

/// Who already uses a name a bot asked for.
#[derive(Debug, PartialEq, Eq)]
pub enum NameHolder {
    /// A bot of the named project.
    Project(String),
    /// One of the owner's bots without a project.
    NoProject,
    /// Every project's coordinator.
    Coordinator,
}

fn row_to_bot(row: &Row<'_>) -> rusqlite::Result<ProjectBot> {
    let skills: String = row.get(4)?;
    let delegation: String = row.get(5)?;
    let face: String = row.get(12)?;
    Ok(ProjectBot {
        id: row.get(0)?,
        name: row.get(1)?,
        coordinator: row.get(2)?,
        face: BotFace::parse(&face).unwrap_or_default(),
        instructions: row.get(3)?,
        skills: serde_json::from_str(&skills).unwrap_or_default(),
        delegation: BotDelegation::parse(&delegation).unwrap_or_default(),
        adapter_id: row.get(6)?,
        model: row.get(7)?,
        chat_id: row.get(8)?,
        shared: false,
        project_id: row.get(9)?,
        memory: row.get(10)?,
        removed_at: row.get(11)?,
    })
}

impl ProjectBotsRepository {
    #[must_use]
    pub fn new(db: Rc<Connection>) -> Self {
        Self { db }
    }

    pub(crate) fn connection(&self) -> &Connection {
        &self.db
    }

    pub(crate) fn settings_store(&self) -> SettingsRepository {
        SettingsRepository::new(Rc::clone(&self.db))
    }

    /// The project's directory. A project without a coordinator gets one;
    /// nothing else is created.
    pub fn directory(&self, project_id: &str) -> Result<BotDirectory, DbError> {
        self.ensure_coordinator(project_id)?;
        let (revision, project_instructions, my_instructions) = self.settings(project_id)?;
        let mut stmt = self.db.prepare(&format!(
            "{SELECT} WHERE project_id = ? ORDER BY coordinator DESC, created_at, rowid"
        ))?;
        let (bots, removed) = stmt
            .query_map([project_id], row_to_bot)?
            .collect::<Result<Vec<_>, _>>()?
            .into_iter()
            .partition(|bot| bot.removed_at.is_none());
        Ok(BotDirectory {
            revision,
            project_instructions,
            my_instructions,
            bots,
            removed,
            coordinator_revision: self.cloud_revision(project_id)?,
        })
    }

    fn settings(&self, project_id: &str) -> Result<(i64, String, String), DbError> {
        let row = self
            .db
            .query_row(
                "SELECT revision, project_instructions, my_instructions FROM project_bot_settings \
                 WHERE project_id = ?",
                [project_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()?;
        Ok(row.unwrap_or_default())
    }

    /// A specialist of this project, or one without a project under `NO_PROJECT_ID`.
    pub fn create(&self, project_id: &str, bot: &NewProjectBot) -> Result<BotCreate, DbError> {
        let tx = self.db.unchecked_transaction()?;
        if let Some(holder) = self.name_holder(&bot.name, project_id, None)? {
            return Ok(BotCreate::NameTaken(holder));
        }
        let face = match bot.face {
            Some(face) => face,
            None => self.new_face(project_id, false)?,
        };
        let id = nanoid::nanoid!();
        self.db.execute(
            "INSERT INTO project_bots (id, project_id, name, instructions, skills, delegation, \
             adapter_id, model, created_at, face) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                id,
                project_id,
                bot.name,
                bot.instructions,
                serde_json::to_string(&bot.skills)?,
                bot.delegation.as_str(),
                bot.adapter_id,
                bot.model,
                now_iso8601(),
                face.as_str()
            ],
        )?;
        tx.commit()?;
        self.get(project_id, &id)?
            .map(|bot| BotCreate::Created(Box::new(bot)))
            .ok_or_else(|| DbError::NotFound { entity: "Bot", id })
    }

    pub fn get(&self, project_id: &str, bot_id: &str) -> Result<Option<ProjectBot>, DbError> {
        Ok(self
            .db
            .query_row(
                &format!("{SELECT} WHERE project_id = ? AND id = ?"),
                [project_id, bot_id],
                row_to_bot,
            )
            .optional()?)
    }

    /// The specialists a chat of `project_id` can ask: the project's, then the ones without a project.
    pub fn askable_bots(&self, project_id: &str) -> Result<Vec<ProjectBot>, DbError> {
        let mut stmt = self.db.prepare(&format!(
            "{SELECT} WHERE project_id IN (?1, ?2) AND coordinator = 0 AND removed_at IS NULL \
             ORDER BY project_id <> ?1, created_at, rowid"
        ))?;
        let rows = stmt.query_map([project_id, NO_PROJECT_ID], row_to_bot)?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    /// The bot a chat of `project_id` asks: one of the project's, or one without a project.
    pub fn askable(&self, project_id: &str, bot_id: &str) -> Result<Option<ProjectBot>, DbError> {
        match self.get(project_id, bot_id)? {
            Some(bot) => Ok(Some(bot)),
            None => self.get(NO_PROJECT_ID, bot_id),
        }
    }

    /// Saves both fields when `revision` is the stored one, and bumps it.
    pub fn save_instructions(
        &self,
        project_id: &str,
        revision: i64,
        project_instructions: &str,
        my_instructions: &str,
    ) -> Result<InstructionsSave, DbError> {
        let tx = self.db.unchecked_transaction()?;
        let (current, ..) = self.settings(project_id)?;
        if current != revision {
            return Ok(InstructionsSave::Stale);
        }
        tx.execute(
            "INSERT INTO project_bot_settings (project_id, revision, project_instructions, \
             my_instructions) VALUES (?1, ?2 + 1, ?3, ?4) ON CONFLICT(project_id) DO UPDATE SET \
             revision = ?2 + 1, project_instructions = ?3, my_instructions = ?4",
            params![project_id, revision, project_instructions, my_instructions],
        )?;
        tx.commit()?;
        Ok(InstructionsSave::Saved(self.directory(project_id)?))
    }

    /// The bot's direct conversation while it can still be used. A binding
    /// to a deleted or archived chat is cleared, so the next open starts anew.
    pub fn live_conversation(&self, bot_id: &str) -> Result<Option<String>, DbError> {
        let chat_id: Option<String> = self
            .db
            .query_row(
                "SELECT chat_id FROM project_bots WHERE id = ?",
                [bot_id],
                |row| row.get(0),
            )
            .optional()?
            .flatten();
        let Some(chat_id) = chat_id else {
            return Ok(None);
        };
        let live: bool = self
            .db
            .query_row(&format!("SELECT {LIVE_CHAT}"), [&chat_id], |row| row.get(0))?;
        if live {
            return Ok(Some(chat_id));
        }
        self.db.execute(
            "UPDATE project_bots SET chat_id = NULL WHERE id = ? AND chat_id = ?",
            [bot_id, &chat_id],
        )?;
        Ok(None)
    }

    /// Binds `chat_id` unless another chat already holds the bot; returns
    /// the chat that holds it.
    pub fn bind_conversation(&self, bot_id: &str, chat_id: &str) -> Result<String, DbError> {
        self.db.execute(
            "UPDATE project_bots SET chat_id = ? WHERE id = ? AND chat_id IS NULL \
             AND removed_at IS NULL",
            [chat_id, bot_id],
        )?;
        let bound: Option<String> = self.db.query_row(
            "SELECT chat_id FROM project_bots WHERE id = ?",
            [bot_id],
            |row| row.get(0),
        )?;
        bound.ok_or_else(|| DbError::NotFound {
            entity: "Bot",
            id: bot_id.to_owned(),
        })
    }
}

#[cfg(test)]
#[path = "project_bots_tests.rs"]
mod tests;
