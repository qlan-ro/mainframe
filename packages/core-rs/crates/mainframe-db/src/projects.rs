use std::path::Path;
use std::rc::Rc;

use mainframe_types::chat::{NO_PROJECT_ID, Project, ProjectKind};
use mainframe_types::time::{now_iso8601, now_ms};
use rusqlite::{Connection, OptionalExtension};

use crate::DbError;

/// A project's working directory: its first linked folder, else `projects.path`.
pub(crate) const EFFECTIVE_PATH_SQL: &str = "COALESCE((SELECT f.path FROM project_folders f \
     WHERE f.project_id = projects.id ORDER BY f.position LIMIT 1), projects.path)";

fn project_select() -> String {
    format!(
        "SELECT projects.id AS id, name, {EFFECTIVE_PATH_SQL} AS effectivePath, kind, \
         created_at AS createdAt, last_opened_at AS lastOpenedAt, \
         parent_project_id AS parentProjectId, \
         pinned_at AS pinnedAt, hidden FROM projects"
    )
}

pub struct ProjectsRepository {
    pub(crate) db: Rc<Connection>,
}

fn row_to_project(row: &rusqlite::Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get("id")?,
        name: row.get("name")?,
        path: row.get("effectivePath")?,
        kind: ProjectKind::parse(&row.get::<_, String>("kind")?).unwrap_or_default(),
        created_at: row.get("createdAt")?,
        last_opened_at: row.get("lastOpenedAt")?,
        // parent_project_id is nullable but always present as a column → the
        // tri-state field is Some(None) for NULL, Some(Some(_)) for a value.
        parent_project_id: Some(row.get::<_, Option<String>>("parentProjectId")?),
        available: None,
        git: None,
        pinned_at: row.get("pinnedAt")?,
        hidden: row.get("hidden")?,
    })
}

impl ProjectsRepository {
    pub fn by_create_request(&self, request_id: &str) -> Result<Option<Project>, DbError> {
        Ok(self
            .db
            .query_row(
                &format!("{} WHERE projects.request_id = ?", project_select()),
                [request_id],
                row_to_project,
            )
            .optional()?)
    }

    pub fn rename(&self, id: &str, name: &str) -> Result<(), DbError> {
        self.db
            .execute("UPDATE projects SET name=?1 WHERE id=?2", [name, id])?;
        Ok(())
    }

    /// Pins or hides it as asked. What isn't given stays, and a pinned project keeps its turn.
    pub fn set_place(
        &self,
        id: &str,
        pinned: Option<bool>,
        hidden: Option<bool>,
    ) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE projects SET hidden = COALESCE(?2, hidden), pinned_at = CASE ?3
                WHEN 1 THEN COALESCE(pinned_at, ?4) WHEN 0 THEN NULL ELSE pinned_at END
             WHERE id = ?1",
            rusqlite::params![id, hidden, pinned, now_iso8601()],
        )?;
        Ok(())
    }

    pub fn new(db: Rc<Connection>) -> Self {
        Self { db }
    }

    /// Excludes the hidden scratch project row (rule 1): every non-project
    /// chat's `project_id` points at it, but it never appears in a listing.
    pub fn list(&self) -> Result<Vec<Project>, DbError> {
        let mut stmt = self.db.prepare(&format!(
            "{} WHERE projects.id != ? ORDER BY last_opened_at DESC",
            project_select()
        ))?;
        let rows = stmt.query_map([NO_PROJECT_ID], row_to_project)?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    /// Returns `None` for the hidden scratch row (rule 1), same as an unknown id.
    pub fn get(&self, id: &str) -> Result<Option<Project>, DbError> {
        if id == NO_PROJECT_ID {
            return Ok(None);
        }
        Ok(self
            .db
            .query_row(
                &format!("{} WHERE projects.id = ?", project_select()),
                [id],
                row_to_project,
            )
            .optional()?)
    }

    /// Matches the registered path (a named project's managed directory), not
    /// linked folders. Returns `None` for the scratch sentinel path (rule 1).
    pub fn get_by_path(&self, path: &str) -> Result<Option<Project>, DbError> {
        let project = self
            .db
            .query_row(
                &format!("{} WHERE projects.path = ?", project_select()),
                [path],
                row_to_project,
            )
            .optional()?;
        Ok(project.filter(|p| p.id != NO_PROJECT_ID))
    }

    /// A removed folder that is added again gets its old id, which its tasks and automations still carry.
    pub fn create(&self, path: &str, name: Option<&str>) -> Result<Project, DbError> {
        let now = now_iso8601();
        let project_name = match name {
            Some(n) if !n.is_empty() => n.to_string(),
            _ => Path::new(path)
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| path.to_string()),
        };

        let tx = self.db.unchecked_transaction()?;
        let returning: Option<String> = tx
            .query_row(
                "DELETE FROM removed_projects WHERE path = ? RETURNING project_id",
                [path],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(id) = &returning {
            // As when an automation is enabled again, slots missed meanwhile are not made up.
            tx.execute(
                "UPDATE automations SET updated_at = MAX(updated_at + 1, ?) WHERE project_id = ?",
                rusqlite::params![now_ms(), id],
            )?;
        }
        let id = returning.unwrap_or_else(|| nanoid::nanoid!());
        tx.execute(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at) VALUES (?, ?, ?, ?, ?)",
            rusqlite::params![id, project_name, path, now, now],
        )?;
        tx.commit()?;

        Ok(Project {
            id,
            name: project_name,
            path: path.to_string(),
            kind: ProjectKind::Path,
            created_at: now.clone(),
            last_opened_at: now,
            parent_project_id: Some(None),
            available: None,
            git: None,
            pinned_at: None,
            hidden: false,
        })
    }

    /// Refuses the hidden scratch project row (rule 1): removing it would
    /// cascade-delete every non-project chat's row.
    pub fn remove(&self, id: &str) -> Result<(), DbError> {
        if id == NO_PROJECT_ID {
            return Err(DbError::Invalid(
                "cannot remove the hidden scratch project".to_string(),
            ));
        }
        let tx = self.db.unchecked_transaction()?;
        crate::credential_grants::keep_cut_off(&tx, "project_id", id)?;
        tx.execute(
            "UPDATE projects SET parent_project_id = NULL WHERE parent_project_id = ?",
            [id],
        )?;
        tx.execute("DELETE FROM chats WHERE project_id = ?", [id])?;
        tx.execute("DELETE FROM project_folders WHERE project_id = ?", [id])?;
        tx.execute(
            "INSERT OR REPLACE INTO removed_projects (path, project_id)
             SELECT path, id FROM projects WHERE id = ? AND kind = 'path'",
            [id],
        )?;
        tx.execute("DELETE FROM projects WHERE id = ?", [id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn removed_paths(&self) -> Result<Vec<String>, DbError> {
        let mut stmt = self.db.prepare("SELECT path FROM removed_projects")?;
        let rows = stmt.query_map([], |row| row.get(0))?;
        Ok(rows.collect::<Result<Vec<_>, _>>()?)
    }

    pub fn set_removed_path(&self, from: &str, to: &str) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE OR REPLACE removed_projects SET path = ? WHERE path = ?",
            [to, from],
        )?;
        Ok(())
    }

    /// The shared project this one is a copy of, as a desktop last said.
    pub fn cloud_project(&self, id: &str) -> Result<Option<String>, DbError> {
        Ok(self.db.query_row(
            "SELECT cloud_project_id FROM projects WHERE id = ?",
            [id],
            |row| row.get(0),
        )?)
    }

    pub fn set_cloud_project(&self, id: &str, cloud_id: &str) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE projects SET cloud_project_id = ? WHERE id = ?",
            [cloud_id, id],
        )?;
        Ok(())
    }

    pub fn set_parent_project(&self, project_id: &str, parent_id: &str) -> Result<(), DbError> {
        self.db.execute(
            "UPDATE projects SET parent_project_id = ? WHERE id = ?",
            rusqlite::params![parent_id, project_id],
        )?;
        Ok(())
    }
}
