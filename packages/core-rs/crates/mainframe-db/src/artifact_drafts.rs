use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;

use crate::{DatabaseManager, DbError};

mod base;
mod previous;

pub use base::{Base, Origin, Publish, Revisions, mark_published};
pub use previous::{
    AgentChange, AgentWrite, Decision, keep_agent_change, previous_files, undo_agent_change,
    write_as_agent,
};

pub const MAX_BYTES: u64 = 10 * 1024 * 1024;
pub const MAX_FILES: usize = 128;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub entrypoint: String,
    pub revision: i64,
    pub created_at: String,
    pub updated_at: String,
    /// Captured on this worker rather than imported from Cloud; publishing never changes it.
    pub locally_created: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base: Option<Base>,
    /// The revision whose files are a published version. Absent when no revision is known to be.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub published_revision: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent_change: Option<AgentChange>,
}

impl Summary {
    /// Only Cloud can say whether an imported draft's reader still belongs to its project.
    pub fn require_agent_access(&self) -> Result<(), DbError> {
        if self.locally_created {
            return Ok(());
        }
        Err(DbError::Invalid(
            "This draft was imported from a shared artifact. Only the user can read or change it."
                .into(),
        ))
    }
}

pub struct DraftFile {
    pub path: String,
    pub content: Vec<u8>,
}

pub struct Draft {
    pub summary: Summary,
    pub files: Vec<DraftFile>,
}

pub enum Save {
    Saved(Box<Draft>),
    Stale,
    TooLarge,
}

const SELECT: &str = "SELECT d.id, d.project_id, d.title, d.entrypoint, d.revision,
    d.created_at, d.updated_at, d.locally_created, b.cloud_project_id, b.membership_id, b.artifact_id, b.version,
    b.published_revision,
    p.revision, p.chat_id, p.changed_at, p.edited_since
    FROM artifact_drafts d LEFT JOIN artifact_draft_bases b ON b.draft_id = d.id
    LEFT JOIN artifact_draft_previous p ON p.draft_id = d.id";

fn summary(row: &Row<'_>) -> rusqlite::Result<Summary> {
    Ok(Summary {
        id: row.get(0)?,
        project_id: row.get(1)?,
        title: row.get(2)?,
        entrypoint: row.get(3)?,
        revision: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        locally_created: row.get(7)?,
        base: base::from_row(row, 8)?,
        published_revision: row.get(12)?,
        agent_change: previous::from_row(row, 13)?,
    })
}

pub fn list(db: &DatabaseManager, project: &str) -> Result<Vec<Summary>, DbError> {
    if db.projects.get(project)?.is_none() {
        return Err(DbError::NotFound {
            entity: "Project",
            id: project.into(),
        });
    }
    let mut statement = db.connection().prepare(&format!(
        "{SELECT} WHERE d.project_id = ? ORDER BY d.updated_at DESC, d.id"
    ))?;
    Ok(statement
        .query_map([project], summary)?
        .collect::<Result<_, _>>()?)
}

fn lookup(db: &Connection, project: &str, id: &str) -> Result<Summary, DbError> {
    db.query_row(
        &format!("{SELECT} WHERE d.project_id = ? AND d.id = ?"),
        [project, id],
        summary,
    )
    .optional()?
    .ok_or_else(|| DbError::NotFound {
        entity: "Draft",
        id: id.into(),
    })
}

fn load(db: &Connection, project: &str, id: &str) -> Result<Draft, DbError> {
    let summary = lookup(db, project, id)?;
    let files = files(db, "artifact_draft_files", id)?;
    Ok(Draft { summary, files })
}

fn files(db: &Connection, table: &'static str, id: &str) -> Result<Vec<DraftFile>, DbError> {
    let sql = format!("SELECT path, content FROM {table} WHERE draft_id = ? ORDER BY path");
    let mut statement = db.prepare(&sql)?;
    let rows = statement.query_map([id], |row| {
        Ok(DraftFile {
            path: row.get(0)?,
            content: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn find(db: &DatabaseManager, project: &str, id: &str) -> Result<Summary, DbError> {
    lookup(db.connection(), project, id)
}

pub fn get(db: &DatabaseManager, project: &str, id: &str) -> Result<Draft, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let draft = load(&tx, project, id)?;
    tx.commit()?;
    Ok(draft)
}

pub fn create(
    db: &DatabaseManager,
    project: &str,
    title: &str,
    entrypoint: &str,
    files: Vec<DraftFile>,
    origin: Option<&Origin>,
) -> Result<Draft, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let id = nanoid::nanoid!();
    let now = now_iso8601();
    tx.execute(
        "INSERT INTO artifact_drafts
         (id, project_id, title, entrypoint, revision, created_at, updated_at, locally_created)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)",
        params![id, project, title, entrypoint, now, now, origin.is_none()],
    )?;
    for file in &files {
        tx.execute(
            "INSERT INTO artifact_draft_files (draft_id, path, content) VALUES (?, ?, ?)",
            params![id, file.path, file.content],
        )?;
    }
    if let Some(Origin { base, same_files }) = origin {
        base::store(&tx, &id, base, same_files.then_some(1))?;
    }
    let summary = lookup(&tx, project, &id)?;
    tx.commit()?;
    Ok(Draft { summary, files })
}

pub fn edit(
    db: &DatabaseManager,
    project: &str,
    id: &str,
    expected: i64,
    files: Vec<DraftFile>,
) -> Result<Save, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let changed = tx.execute(
        "UPDATE artifact_drafts SET revision = revision + 1, updated_at = ?
         WHERE project_id = ? AND id = ? AND revision = ?",
        params![now_iso8601(), project, id, expected],
    )?;
    if changed == 0 {
        lookup(&tx, project, id)?;
        return Ok(Save::Stale);
    }
    for file in files {
        if tx.execute(
            "UPDATE artifact_draft_files SET content = ? WHERE draft_id = ? AND path = ?",
            params![file.content, id, file.path],
        )? == 0
        {
            return Err(DbError::Invalid(
                "File does not belong to this draft".into(),
            ));
        }
    }
    let size: u64 = tx.query_row(
        "SELECT SUM(length(content)) FROM artifact_draft_files WHERE draft_id = ?",
        [id],
        |row| row.get(0),
    )?;
    if size > MAX_BYTES {
        return Ok(Save::TooLarge);
    }
    previous::note_edit(&tx, id)?;
    let draft = load(&tx, project, id)?;
    tx.commit()?;
    Ok(Save::Saved(Box::new(draft)))
}

/// The title is not part of the content, so renaming keeps the revision and open edits valid.
pub fn rename(
    db: &DatabaseManager,
    project: &str,
    id: &str,
    title: &str,
) -> Result<Draft, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    tx.execute(
        "UPDATE artifact_drafts SET title = ?, updated_at = ? WHERE project_id = ? AND id = ?",
        params![title, now_iso8601(), project, id],
    )?;
    let draft = load(&tx, project, id)?;
    tx.commit()?;
    Ok(draft)
}

pub fn delete(db: &DatabaseManager, project: &str, id: &str) -> Result<(), DbError> {
    let tx = db.connection().unchecked_transaction()?;
    lookup(&tx, project, id)?;
    tx.execute("DELETE FROM artifact_drafts WHERE id = ?", [id])?;
    tx.execute(
        "DELETE FROM artifact_preview_permissions
         WHERE project_id = ? AND kind = 'draft' AND artifact_id = ?",
        [project, id],
    )?;
    tx.commit()?;
    Ok(())
}
