//! How a private bot ends: a removed specialist, or a coordinator another one
//! replaced. The row stays, so past conversations and consults still name it.

use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::{
    COORDINATOR_INSTRUCTIONS, COORDINATOR_NAME, CoordinatorReplacement,
    PERSONAL_ASSISTANT_INSTRUCTIONS, PERSONAL_ASSISTANT_NAME, ProjectBot,
};
use mainframe_types::time::now_iso8601;
use rusqlite::{OptionalExtension, params};

use crate::DbError;
use crate::project_bots::ProjectBotsRepository;
use crate::project_handoffs::UNSTARTED;

/// What a coordinator is called where a specialist of every project already has its name.
const COORDINATOR_NAME_TAKEN: &str = "Atlas";
const CLOUD_REVISION: &str = "projectCoordinatorRevision";

pub enum BotRemoval {
    Removed(Box<ProjectBot>),
    /// A project always has a coordinator, so it is replaced instead.
    Coordinator,
    Missing,
}

pub enum CoordinatorReplace {
    Replaced {
        coordinator: ProjectBot,
        /// The old coordinator's conversation while it is still open.
        old_chat: Option<String>,
    },
    /// Another replacement came first.
    Stale(ProjectBot),
}

impl ProjectBotsRepository {
    /// Adds the project's first coordinator. A read of a directory that has one writes nothing.
    pub(crate) fn ensure_coordinator(&self, project_id: &str) -> Result<(), DbError> {
        let exists: bool = self.connection().query_row(
            "SELECT EXISTS (SELECT 1 FROM project_bots WHERE project_id = ? AND coordinator = 1)",
            [project_id],
            |row| row.get(0),
        )?;
        if exists {
            return Ok(());
        }
        let (name, instructions) = if project_id == NO_PROJECT_ID {
            (PERSONAL_ASSISTANT_NAME, PERSONAL_ASSISTANT_INSTRUCTIONS)
        } else {
            let taken: bool = self.connection().query_row(
                "SELECT EXISTS (SELECT 1 FROM personal_bots WHERE removed_at IS NULL \
                 AND name = ? COLLATE NOCASE)",
                [COORDINATOR_NAME],
                |row| row.get(0),
            )?;
            let name = if taken {
                COORDINATOR_NAME_TAKEN
            } else {
                COORDINATOR_NAME
            };
            (name, COORDINATOR_INSTRUCTIONS)
        };
        self.connection().execute(
            "INSERT OR IGNORE INTO project_bots (id, project_id, name, coordinator, instructions, \
             created_at) VALUES (?, ?, ?, 1, ?, ?)",
            params![
                nanoid::nanoid!(),
                project_id,
                name,
                instructions,
                now_iso8601()
            ],
        )?;
        Ok(())
    }

    /// Marks a specialist removed and declines each proposal to it that never
    /// started. A
    /// personal specialist goes from every project that lists it.
    pub fn remove_bot(&self, project_id: &str, bot_id: &str) -> Result<BotRemoval, DbError> {
        let tx = self.connection().unchecked_transaction()?;
        let Some(bot) = self.get(project_id, bot_id)? else {
            return Ok(BotRemoval::Missing);
        };
        if bot.coordinator {
            return Ok(BotRemoval::Coordinator);
        }
        let now = now_iso8601();
        if let Some(personal) = self.personal_id(bot_id)? {
            tx.execute(
                "UPDATE personal_bots SET removed_at = ?2 WHERE id = ?1 AND removed_at IS NULL",
                [&personal, &now],
            )?;
            tx.execute(
                "UPDATE project_bots SET removed_at = ?2 WHERE personal_id = ?1 AND removed_at IS NULL",
                [&personal, &now],
            )?;
        } else {
            tx.execute(
                "UPDATE project_bots SET removed_at = ?2 WHERE id = ?1 AND removed_at IS NULL",
                [bot_id, &now],
            )?;
        }
        tx.execute(
            &format!(
                "UPDATE project_handoff_proposals SET status = 'declined', decided_at = ?
                 WHERE (status = 'pending' OR ({UNSTARTED}))
                 AND bot_id IN (SELECT id FROM project_bots WHERE removed_at IS NOT NULL)"
            ),
            [&now],
        )?;
        tx.commit()?;
        Ok(match self.get(project_id, bot_id)? {
            Some(bot) => BotRemoval::Removed(Box::new(bot)),
            None => BotRemoval::Missing,
        })
    }

    /// The removed bot whose direct conversation or consult `chat_id` is.
    pub fn removed_bot(&self, chat_id: &str) -> Result<Option<String>, DbError> {
        Ok(self
            .connection()
            .query_row(
                "SELECT name FROM project_bots WHERE removed_at IS NOT NULL AND (chat_id = ?1
                 OR id = (SELECT bot_id FROM project_bot_consults WHERE chat_id = ?1))",
                [chat_id],
                |row| row.get(0),
            )
            .optional()?)
    }

    /// The project's one active coordinator, created when it has none.
    pub(crate) fn coordinator(&self, project_id: &str) -> Result<ProjectBot, DbError> {
        self.directory(project_id)?
            .bots
            .into_iter()
            .find(|bot| bot.coordinator)
            .ok_or_else(|| DbError::NotFound {
                entity: "Coordinator",
                id: project_id.to_owned(),
            })
    }

    /// Puts a new coordinator in the place of `previous_id`. It keeps the
    /// project's delegation setting and starts with an empty memory. Repeating
    /// a request, or a Cloud revision already applied, changes nothing.
    pub fn replace_coordinator(
        &self,
        project_id: &str,
        next: &CoordinatorReplacement,
    ) -> Result<CoordinatorReplace, DbError> {
        let tx = self.connection().unchecked_transaction()?;
        let current = self.coordinator(project_id)?;
        if current.id == next.previous_id {
            let applied = self.cloud_revision(project_id)?;
            if next.cloud_revision == Some(applied) {
                tx.commit()?;
                return Ok(CoordinatorReplace::Replaced {
                    coordinator: current,
                    old_chat: None,
                });
            }
            self.swap_coordinator(project_id, &current, next)?;
        } else {
            let previous = self.get(project_id, &next.previous_id)?;
            if current.name != next.name || !previous.is_some_and(|bot| bot.coordinator) {
                return Ok(CoordinatorReplace::Stale(current));
            }
        }
        if let Some(revision) = next.cloud_revision {
            self.settings_store()
                .set(CLOUD_REVISION, project_id, &revision.to_string())?;
        }
        let replaced = CoordinatorReplace::Replaced {
            coordinator: self.coordinator(project_id)?,
            old_chat: self.open_chat(&next.previous_id)?,
        };
        tx.commit()?;
        Ok(replaced)
    }

    fn swap_coordinator(
        &self,
        project_id: &str,
        current: &ProjectBot,
        next: &CoordinatorReplacement,
    ) -> Result<(), DbError> {
        let (db, now) = (self.connection(), now_iso8601());
        db.execute(
            "UPDATE project_bots SET removed_at = ?2 WHERE id = ?1",
            [&current.id, &now],
        )?;
        db.execute(
            "INSERT INTO project_bots (id, project_id, name, coordinator, instructions, \
             delegation, adapter_id, model, created_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)",
            params![
                nanoid::nanoid!(),
                project_id,
                next.name,
                COORDINATOR_INSTRUCTIONS,
                current.delegation.as_str(),
                next.adapter_id,
                next.model,
                now
            ],
        )?;
        Ok(())
    }

    fn open_chat(&self, bot_id: &str) -> Result<Option<String>, DbError> {
        Ok(self
            .connection()
            .query_row(
                "SELECT c.id FROM project_bots b JOIN chats c ON c.id = b.chat_id
                 WHERE b.id = ? AND c.deleted_at IS NULL AND c.status <> 'archived'",
                [bot_id],
                |row| row.get(0),
            )
            .optional()?)
    }

    pub(crate) fn cloud_revision(&self, project_id: &str) -> Result<i64, DbError> {
        let stored = self.settings_store().get(CLOUD_REVISION, project_id)?;
        Ok(stored.and_then(|raw| raw.parse().ok()).unwrap_or_default())
    }
}
