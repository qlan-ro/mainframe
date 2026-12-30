//! What an agent's write to a draft replaced, kept until a person undoes it or keeps it.

use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, Row, params};
use serde::Serialize;

use super::{Draft, DraftFile, MAX_BYTES, MAX_FILES, Save, files, load, lookup};
use crate::{DatabaseManager, DbError};

/// An agent's write that a person has not decided on yet.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentChange {
    pub chat_id: String,
    /// The last revision before the agent wrote, which undo restores.
    pub previous_revision: i64,
    pub changed_at: String,
    /// The person saved an edit after the agent first wrote. Undo drops it too.
    pub edited_since: bool,
}

pub struct AgentWrite<'a> {
    pub chat_id: &'a str,
    pub expected_revision: i64,
    /// Added, or replacing the file at the same path. Every other file stays.
    pub files: Vec<DraftFile>,
    pub remove: Vec<String>,
}

pub enum Decision {
    Done(Box<Draft>),
    Stale,
    NothingToUndo,
}

pub(super) fn from_row(row: &Row<'_>, start: usize) -> rusqlite::Result<Option<AgentChange>> {
    let Some(previous_revision) = row.get(start)? else {
        return Ok(None);
    };
    Ok(Some(AgentChange {
        previous_revision,
        chat_id: row.get(start + 1)?,
        changed_at: row.get(start + 2)?,
        edited_since: row.get(start + 3)?,
    }))
}

pub(super) fn note_edit(db: &Connection, draft: &str) -> Result<(), DbError> {
    db.execute(
        "UPDATE artifact_draft_previous SET edited_since = 1 WHERE draft_id = ?",
        [draft],
    )?;
    Ok(())
}

pub(super) fn discard(db: &Connection, draft: &str) -> Result<(), DbError> {
    db.execute(
        "DELETE FROM artifact_draft_previous WHERE draft_id = ?",
        [draft],
    )?;
    Ok(())
}

/// A second write before the person decides keeps the first one's snapshot, so undo
/// always returns to content no agent wrote unseen.
fn remember(db: &Connection, draft: &str, revision: i64, chat: &str) -> Result<(), DbError> {
    let now = now_iso8601();
    let first = db.execute(
        "INSERT INTO artifact_draft_previous (draft_id, revision, chat_id, changed_at)
         VALUES (?, ?, ?, ?) ON CONFLICT(draft_id) DO NOTHING",
        params![draft, revision, chat, now],
    )? == 1;
    if first {
        db.execute(
            "INSERT INTO artifact_draft_previous_files (draft_id, path, content)
             SELECT draft_id, path, content FROM artifact_draft_files WHERE draft_id = ?",
            [draft],
        )?;
    } else {
        db.execute(
            "UPDATE artifact_draft_previous SET chat_id = ?, changed_at = ? WHERE draft_id = ?",
            params![chat, now, draft],
        )?;
    }
    Ok(())
}

fn bump(db: &Connection, draft: &str) -> Result<(), DbError> {
    db.execute(
        "UPDATE artifact_drafts SET revision = revision + 1, updated_at = ? WHERE id = ?",
        params![now_iso8601(), draft],
    )?;
    Ok(())
}

fn apply(db: &Connection, draft: &str, write: &AgentWrite<'_>) -> Result<(), DbError> {
    for path in &write.remove {
        if db.execute(
            "DELETE FROM artifact_draft_files WHERE draft_id = ? AND path = ?",
            [draft, path],
        )? == 0
        {
            return Err(DbError::Invalid(
                "File does not belong to this draft".into(),
            ));
        }
    }
    for file in &write.files {
        db.execute(
            "INSERT INTO artifact_draft_files (draft_id, path, content) VALUES (?, ?, ?)
             ON CONFLICT(draft_id, path) DO UPDATE SET content = excluded.content",
            params![draft, file.path, file.content],
        )?;
    }
    Ok(())
}

/// Writes an agent's revision, unless the draft moved on since the agent read it.
pub fn write_as_agent(
    db: &DatabaseManager,
    project: &str,
    id: &str,
    write: &AgentWrite<'_>,
) -> Result<Save, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let current = lookup(&tx, project, id)?;
    current.require_agent_access()?;
    if current.revision != write.expected_revision {
        return Ok(Save::Stale);
    }
    remember(&tx, id, current.revision, write.chat_id)?;
    apply(&tx, id, write)?;
    let (count, size, opens): (usize, u64, bool) = tx.query_row(
        "SELECT COUNT(*), COALESCE(SUM(length(content)), 0), COALESCE(MAX(path = ?), 0)
         FROM artifact_draft_files WHERE draft_id = ?",
        [&current.entrypoint, id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;
    if !opens {
        return Err(DbError::Invalid("Keep the entrypoint in the draft".into()));
    }
    if count > MAX_FILES {
        return Err(DbError::Invalid("A draft holds at most 128 files".into()));
    }
    if size > MAX_BYTES {
        return Ok(Save::TooLarge);
    }
    bump(&tx, id)?;
    let draft = load(&tx, project, id)?;
    tx.commit()?;
    Ok(Save::Saved(Box::new(draft)))
}

/// The draft as it was before the agent's change. `None` when no change waits for a decision.
pub fn previous_files(
    db: &DatabaseManager,
    project: &str,
    id: &str,
) -> Result<Option<(AgentChange, Vec<DraftFile>)>, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let Some(change) = lookup(&tx, project, id)?.agent_change else {
        return Ok(None);
    };
    let files = files(&tx, "artifact_draft_previous_files", id)?;
    tx.commit()?;
    Ok(Some((change, files)))
}

/// Restores what the agent replaced, as a new revision so older copies stay stale.
pub fn undo_agent_change(
    db: &DatabaseManager,
    project: &str,
    id: &str,
    expected: i64,
) -> Result<Decision, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    let current = lookup(&tx, project, id)?;
    if current.revision != expected {
        return Ok(Decision::Stale);
    }
    let Some(change) = current.agent_change else {
        return Ok(Decision::NothingToUndo);
    };
    tx.execute("DELETE FROM artifact_draft_files WHERE draft_id = ?", [id])?;
    tx.execute(
        "INSERT INTO artifact_draft_files (draft_id, path, content)
         SELECT draft_id, path, content FROM artifact_draft_previous_files WHERE draft_id = ?",
        [id],
    )?;
    discard(&tx, id)?;
    bump(&tx, id)?;
    // The new revision has the files of an earlier one, and with them its place as the published one.
    tx.execute(
        "UPDATE artifact_draft_bases SET published_revision = ?
         WHERE draft_id = ? AND published_revision = ?",
        params![expected + 1, id, change.previous_revision],
    )?;
    let draft = load(&tx, project, id)?;
    tx.commit()?;
    Ok(Decision::Done(Box::new(draft)))
}

/// Accepts the agent's change. Repeating it is harmless.
pub fn keep_agent_change(
    db: &DatabaseManager,
    project: &str,
    id: &str,
    expected: i64,
) -> Result<Decision, DbError> {
    let tx = db.connection().unchecked_transaction()?;
    if lookup(&tx, project, id)?.revision != expected {
        return Ok(Decision::Stale);
    }
    discard(&tx, id)?;
    let draft = load(&tx, project, id)?;
    tx.commit()?;
    Ok(Decision::Done(Box::new(draft)))
}
