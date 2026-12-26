//! Shared project instructions and explicitly shared knowledge sentences.
//! Both are sent to members' provider prompts, which hold a fixed number of bytes: the
//! sizes match `TURN_CONTEXT_LIMITS` in `packages/types`.

use axum::http::StatusCode;
use rusqlite::{OptionalExtension, Row, Transaction, params};
use serde::{Deserialize, Serialize};

use crate::access::Access;
use crate::error::ApiError;
use crate::store::{new_id, now};
use crate::validate::{client_id, required_text};

/// In UTF-8 bytes. Longer texts from before still load.
pub(crate) const INSTRUCTIONS_MAX: usize = 8_000;
pub(crate) const ENTRY_MAX: usize = 500;
pub(crate) const ENTRIES_MAX: i64 = 100;
/// In UTF-8 bytes, over all entries.
pub(crate) const ENTRIES_BUDGET: i64 = 16_000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Knowledge {
    pub instructions: String,
    pub revision: i64,
    pub author_id: Option<String>,
    pub updated_at: Option<String>,
    pub entries: Vec<KnowledgeEntry>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KnowledgeEntry {
    pub id: String,
    pub author_id: String,
    pub text: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstructionRevision {
    pub revision: i64,
    pub instructions: String,
    pub author_id: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstructionsEdit {
    pub revision: i64,
    pub instructions: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewKnowledgeEntry {
    pub text: String,
    pub request_id: String,
}

fn read_revision(row: &Row<'_>) -> rusqlite::Result<InstructionRevision> {
    Ok(InstructionRevision {
        revision: row.get(0)?,
        instructions: row.get(1)?,
        author_id: row.get(2)?,
        updated_at: row.get(3)?,
    })
}

const REVISIONS: &str = "SELECT revision, instructions, author_id, updated_at
     FROM knowledge_revisions WHERE project_id = ?1 ORDER BY revision DESC";

pub(crate) fn get(tx: &Transaction<'_>, access: &Access) -> Result<Knowledge, ApiError> {
    for_project(tx, &access.project.id)
}

pub(crate) fn for_project(tx: &Transaction<'_>, project: &str) -> Result<Knowledge, ApiError> {
    let current = tx
        .query_row(&format!("{REVISIONS} LIMIT 1"), [project], read_revision)
        .optional()?;
    let mut stmt = tx.prepare(
        "SELECT id, author_id, text, created_at FROM knowledge_entries
         WHERE project_id = ?1 AND deleted_at IS NULL ORDER BY created_at, rowid",
    )?;
    let entries = stmt
        .query_map([project], |row| {
            Ok(KnowledgeEntry {
                id: row.get(0)?,
                author_id: row.get(1)?,
                text: row.get(2)?,
                created_at: row.get(3)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    Ok(match current {
        Some(c) => Knowledge {
            instructions: c.instructions,
            revision: c.revision,
            author_id: Some(c.author_id),
            updated_at: Some(c.updated_at),
            entries,
        },
        None => Knowledge {
            instructions: String::new(),
            revision: 0,
            author_id: None,
            updated_at: None,
            entries,
        },
    })
}

pub(crate) fn revisions(
    tx: &Transaction<'_>,
    access: &Access,
) -> Result<Vec<InstructionRevision>, ApiError> {
    let mut stmt = tx.prepare(REVISIONS)?;
    let rows = stmt.query_map([&access.project.id], read_revision)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// Records a new instruction revision; saving unchanged text records nothing.
pub(crate) fn save(
    tx: &Transaction<'_>,
    access: &Access,
    edit: InstructionsEdit,
) -> Result<Knowledge, ApiError> {
    if !access.is_owner() {
        return Err(ApiError::owner_required());
    }
    let instructions = instructions_text(edit.instructions.trim())?;
    let current = get(tx, access)?;
    if edit.revision != current.revision {
        return Err(ApiError::conflict(
            "stale_revision",
            "The project instructions changed. Reload them and try again.",
        ));
    }
    if instructions == current.instructions {
        return Ok(current);
    }
    tx.execute(
        "INSERT INTO knowledge_revisions (project_id, revision, instructions, author_id, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![
            access.project.id,
            current.revision + 1,
            instructions,
            access.membership_id(),
            now()
        ],
    )?;
    get(tx, access)
}

fn instructions_text(text: &str) -> Result<String, ApiError> {
    if text.len() > INSTRUCTIONS_MAX {
        return Err(ApiError::bad_request(
            "invalid_request",
            "The project instructions are too long. Shorten them and save again.",
        ));
    }
    Ok(text.to_owned())
}

fn entry_text(text: &str) -> Result<String, ApiError> {
    let text = required_text("text", text, ENTRY_MAX)?;
    if text.chars().any(char::is_control) {
        return Err(ApiError::bad_request(
            "invalid_request",
            "Share one line of knowledge at a time.",
        ));
    }
    Ok(text)
}

fn check_budget(
    tx: &Transaction<'_>,
    project_id: &str,
    text: &str,
    exclude: Option<&str>,
) -> Result<(), ApiError> {
    let (count, used): (i64, i64) = tx.query_row(
        "SELECT COUNT(*), COALESCE(SUM(length(CAST(text AS BLOB))), 0) FROM knowledge_entries
         WHERE project_id = ?1 AND deleted_at IS NULL AND id IS NOT ?2",
        params![project_id, exclude],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    let size = i64::try_from(text.len()).unwrap_or(i64::MAX);
    if count >= ENTRIES_MAX || used.saturating_add(size) > ENTRIES_BUDGET {
        return Err(ApiError::conflict(
            "knowledge_full",
            "Project knowledge is full. Remove an entry before adding another.",
        ));
    }
    Ok(())
}

/// Adds one sentence the caller chose to share. A retry with the same
/// `requestId` changes nothing, even after the entry was removed.
pub(crate) fn add(
    tx: &Transaction<'_>,
    access: &Access,
    input: NewKnowledgeEntry,
) -> Result<Knowledge, ApiError> {
    let request_id = client_id("requestId", &input.request_id)?;
    let text = entry_text(&input.text)?;
    let previous: Option<(String, Option<String>)> = tx
        .query_row(
            "SELECT text, deleted_at FROM knowledge_entries
             WHERE project_id = ?1 AND author_id = ?2 AND request_id = ?3",
            [&access.project.id, access.membership_id(), &request_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    match previous {
        Some((saved, None)) if saved != text => Err(ApiError::conflict(
            "request_id_reused",
            "This requestId was already used for different content.",
        )),
        Some(_) => get(tx, access),
        None => {
            check_budget(tx, &access.project.id, &text, None)?;
            tx.execute(
                "INSERT INTO knowledge_entries (id, project_id, author_id, text, request_id, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    new_id(),
                    access.project.id,
                    access.membership_id(),
                    text,
                    request_id,
                    now()
                ],
            )?;
            get(tx, access)
        }
    }
}

#[derive(Deserialize)]
pub(crate) struct EntryEdit {
    text: String,
    previous: String,
}

pub(crate) fn change(
    tx: &Transaction<'_>,
    access: &Access,
    entry_id: &str,
    edit: Option<EntryEdit>,
) -> Result<Knowledge, ApiError> {
    let entry: Option<(String, Option<String>)> = tx
        .query_row(
            "SELECT author_id, deleted_at FROM knowledge_entries WHERE id = ?1 AND project_id = ?2",
            [entry_id, &access.project.id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    let Some((author_id, deleted_at)) = entry else {
        return Err(ApiError::not_found(
            "entry_not_found",
            "This knowledge entry is unavailable.",
        ));
    };
    if author_id != access.membership_id() && !access.is_owner() {
        return Err(ApiError::new(
            StatusCode::FORBIDDEN,
            "author_or_owner_required",
            "Only its author or the project owner can change this entry.",
        ));
    }
    if let Some(edit) = edit {
        let text = entry_text(&edit.text)?;
        check_budget(tx, &access.project.id, &text, Some(entry_id))?;
        if tx.execute(
            "UPDATE knowledge_entries SET text=?2 WHERE id=?1 AND deleted_at IS NULL AND text=?3",
            params![entry_id, text, edit.previous],
        )? == 0
        {
            return Err(ApiError::conflict(
                "stale_entry",
                "This note changed. Reopen the project to read it.",
            ));
        }
    } else if deleted_at.is_none() {
        tx.execute(
            "UPDATE knowledge_entries SET text = '', deleted_at = ?2 WHERE id = ?1",
            params![entry_id, now()],
        )?;
    }
    get(tx, access)
}
