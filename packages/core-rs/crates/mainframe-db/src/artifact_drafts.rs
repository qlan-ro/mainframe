use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;

use crate::{DatabaseManager, DbError};

pub const MAX_BYTES: u64 = 10 * 1024 * 1024;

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
    Saved(Draft),
    Stale,
    TooLarge,
}

const SELECT: &str = "SELECT id, project_id, title, entrypoint, revision, created_at, updated_at FROM artifact_drafts";

fn summary(row: &Row<'_>) -> rusqlite::Result<Summary> {
    Ok(Summary {
        id: row.get(0)?,
        project_id: row.get(1)?,
        title: row.get(2)?,
        entrypoint: row.get(3)?,
        revision: row.get(4)?,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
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
        "{SELECT} WHERE project_id = ? ORDER BY updated_at DESC, id"
    ))?;
    Ok(statement
        .query_map([project], summary)?
        .collect::<Result<_, _>>()?)
}

fn lookup(db: &Connection, project: &str, id: &str) -> Result<Summary, DbError> {
    db.query_row(
        &format!("{SELECT} WHERE project_id = ? AND id = ?"),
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
    let mut statement = db.prepare(
        "SELECT path, content FROM artifact_draft_files WHERE draft_id = ? ORDER BY path",
    )?;
    let files = statement
        .query_map([id], |row| {
            Ok(DraftFile {
                path: row.get(0)?,
                content: row.get(1)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(Draft { summary, files })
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
) -> Result<Draft, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let id = nanoid::nanoid!();
    let now = now_iso8601();
    tx.execute(
        "INSERT INTO artifact_drafts
         (id, project_id, title, entrypoint, revision, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)",
        params![id, project, title, entrypoint, now, now],
    )?;
    for file in &files {
        tx.execute(
            "INSERT INTO artifact_draft_files (draft_id, path, content) VALUES (?, ?, ?)",
            params![id, file.path, file.content],
        )?;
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
    let draft = load(&tx, project, id)?;
    tx.commit()?;
    Ok(Save::Saved(draft))
}
