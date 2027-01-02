use mainframe_types::chat::{NO_PROJECT_ID, NewChat, Project, ProjectKind};
use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension};

use crate::projects::EFFECTIVE_PATH_SQL;
use crate::{ChatsRepository, DbError, ProjectsRepository};

/// A project chat's bound folder and, beside it, its additional inputs as JSON.
pub(crate) fn bound_folders(new_chat: &NewChat) -> Result<(Option<&str>, Option<String>), DbError> {
    let bound = new_chat
        .bound_project_path
        .as_deref()
        .filter(|s| !s.is_empty() && new_chat.project_id != NO_PROJECT_ID);
    let inputs = bound
        .and(Some(&new_chat.input_folders))
        .filter(|inputs| !inputs.is_empty())
        .map(serde_json::to_string)
        .transpose()?;
    Ok((bound, inputs))
}

impl ChatsRepository {
    pub fn bind_project_path(&self, chat_id: &str) -> Result<Option<String>, DbError> {
        self.db.execute(
            &format!(
                "UPDATE chats SET bound_project_path = (
                    SELECT {EFFECTIVE_PATH_SQL} FROM projects WHERE projects.id = chats.project_id
                 ) WHERE id = ? AND bound_project_path IS NULL
                   AND project_id IN (SELECT id FROM projects WHERE kind = 'named')"
            ),
            [chat_id],
        )?;
        Ok(self.db.query_row(
            "SELECT bound_project_path FROM chats WHERE id = ?",
            [chat_id],
            |row| row.get(0),
        )?)
    }
}

/// A named project to insert. `managed_path` must be unique across projects.
pub struct NewNamedProject<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub managed_path: &'a str,
    pub request_id: Option<&'a str>,
    pub folders: &'a [String],
}

fn replace_folders(db: &Connection, project_id: &str, folders: &[String]) -> Result<(), DbError> {
    db.execute(
        "DELETE FROM project_folders WHERE project_id = ?",
        [project_id],
    )?;
    let mut insert =
        db.prepare("INSERT INTO project_folders (project_id, position, path) VALUES (?, ?, ?)")?;
    for (position, path) in folders.iter().enumerate() {
        insert.execute(rusqlite::params![project_id, position as i64, path])?;
    }
    Ok(())
}

impl ProjectsRepository {
    pub fn create_named(&self, new: &NewNamedProject<'_>) -> Result<Project, DbError> {
        let now = now_iso8601();
        let tx = self.db.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO projects (id, name, path, kind, created_at, last_opened_at, request_id) \
             VALUES (?, ?, ?, 'named', ?, ?, ?)",
            rusqlite::params![new.id, new.name, new.managed_path, now, now, new.request_id],
        )?;
        replace_folders(&tx, new.id, new.folders)?;
        tx.commit()?;
        Ok(Project {
            id: new.id.to_string(),
            name: new.name.to_string(),
            path: new
                .folders
                .first()
                .map_or_else(|| new.managed_path.to_string(), String::clone),
            kind: ProjectKind::Named,
            created_at: now.clone(),
            last_opened_at: now,
            parent_project_id: Some(None),
            available: None,
            git: None,
            pinned_at: None,
            hidden: false,
        })
    }

    /// The managed working directory of a named project; `None` for a path
    /// project or an unknown id.
    pub fn managed_path(&self, id: &str) -> Result<Option<String>, DbError> {
        Ok(self
            .db
            .query_row(
                "SELECT path FROM projects WHERE id = ? AND kind = 'named'",
                [id],
                |row| row.get(0),
            )
            .optional()?)
    }

    pub fn managed_path_in_use(&self, id: &str) -> Result<bool, DbError> {
        Ok(self.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM chats c JOIN projects p ON c.bound_project_path = p.path
               WHERE p.id = ? AND c.deleted_at IS NULL)",
            [id],
            |row| row.get(0),
        )?)
    }

    /// Linked folders in order; empty for a path project.
    pub fn folders(&self, id: &str) -> Result<Vec<String>, DbError> {
        let mut stmt = self
            .db
            .prepare("SELECT path FROM project_folders WHERE project_id = ? ORDER BY position")?;
        let rows = stmt.query_map([id], |row| row.get(0))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// Replaces a named project's links. Refuses a path project, whose
    /// directory is its identity.
    pub fn set_folders(&self, id: &str, folders: &[String]) -> Result<(), DbError> {
        if self.managed_path(id)?.is_none() {
            return Err(DbError::Invalid(format!("{id} is not a named project")));
        }
        let tx = self.db.unchecked_transaction()?;
        replace_folders(&tx, id, folders)?;
        tx.commit()?;
        Ok(())
    }
}
