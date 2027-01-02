//! Tracks local edit times and, separately, which incoming fields those edits
//! superseded during an upload. Only the latter belong to the pairing.
//!
//! The helpers take a connection so the todo write and its stamps commit in
//! one transaction.

use rusqlite::{Connection, params};

use crate::todos::input::PatchTodo;
use crate::todos::types::{Todo, TodoStatus};
use crate::todos_github::reconcile::{Superseded, TouchTimes};

const TRACKED_FIELDS: [&str; 3] = ["title", "body", "state"];

fn stamp(db: &Connection, todo_id: &str, field: &str, at: &str) -> rusqlite::Result<()> {
    db.execute(
        "INSERT INTO github_touch (todo_id, field, changed_at) VALUES (?, ?, ?)
         ON CONFLICT(todo_id, field) DO UPDATE SET changed_at = excluded.changed_at",
        params![todo_id, field, at],
    )?;
    Ok(())
}

/// A freshly created todo starts fully "locally recent" — every tracked field
/// stamps at creation time.
pub(crate) fn stamp_create(db: &Connection, todo_id: &str, at: &str) -> rusqlite::Result<()> {
    for field in TRACKED_FIELDS {
        stamp(db, todo_id, field, at)?;
    }
    Ok(())
}

/// Compares the pre-update row against the incoming patch. `title`/`body`
/// stamp only on an actual value change (rewriting the held value stamps
/// nothing); `status` stamps `state` only when the write crosses the `done`
/// boundary. Every other field `patch_todo` accepts is untracked by design.
pub(crate) fn stamp_patch(
    db: &Connection,
    existing: &Todo,
    patch: &PatchTodo,
    at: &str,
) -> rusqlite::Result<()> {
    if patch
        .title
        .as_deref()
        .is_some_and(|title| title != existing.title)
    {
        stamp(db, &existing.id, "title", at)?;
    }
    if patch
        .body
        .as_deref()
        .is_some_and(|body| body != existing.body)
    {
        stamp(db, &existing.id, "body", at)?;
    }
    if let Some(next) = &patch.status {
        stamp_move(db, &existing.id, &existing.status, next, at)?;
    }
    if patch
        .resolution
        .as_ref()
        .is_some_and(|reason| *reason != existing.resolution)
    {
        stamp(db, &existing.id, "state", at)?;
    }
    Ok(())
}

/// open↔in_progress never stamps; crossing the `done` boundary in either
/// direction stamps `state`.
pub(crate) fn stamp_move(
    db: &Connection,
    todo_id: &str,
    prev_status: &TodoStatus,
    next_status: &TodoStatus,
    at: &str,
) -> rusqlite::Result<()> {
    if (*prev_status == TodoStatus::Done) != (*next_status == TodoStatus::Done) {
        stamp(db, todo_id, "state", at)?;
    }
    Ok(())
}

/// The touch half of the delete-todo cascade (AC24).
pub(crate) fn clear_for_todo(db: &Connection, todo_id: &str) -> rusqlite::Result<()> {
    db.execute("DELETE FROM github_touch WHERE todo_id = ?", [todo_id])?;
    Ok(())
}

pub(super) fn clear_superseded(db: &Connection, todo_id: &str) -> rusqlite::Result<()> {
    db.execute(
        "DELETE FROM github_touch WHERE todo_id = ? AND field GLOB 'superseded:*'",
        [todo_id],
    )?;
    Ok(())
}

pub(super) fn save_superseded(
    db: &Connection,
    todo_id: &str,
    fields: &Superseded,
    at: &str,
) -> rusqlite::Result<()> {
    clear_superseded(db, todo_id)?;
    for (field, pending) in [
        ("superseded:title", fields.title),
        ("superseded:body", fields.body),
        ("superseded:state", fields.state),
    ] {
        if pending {
            stamp(db, todo_id, field, at)?;
        }
    }
    Ok(())
}

pub(super) fn read(db: &Connection, todo_id: &str) -> rusqlite::Result<(TouchTimes, Superseded)> {
    let mut statement =
        db.prepare("SELECT field, changed_at FROM github_touch WHERE todo_id = ?")?;
    let mut rows = statement.query([todo_id])?;
    let mut times = TouchTimes::default();
    let mut superseded = Superseded::default();
    while let Some(row) = rows.next()? {
        let field: String = row.get(0)?;
        let at: Option<String> = row.get(1)?;
        match field.as_str() {
            "title" => times.title_at = at,
            "body" => times.body_at = at,
            "state" => times.state_at = at,
            "superseded:title" => superseded.title = true,
            "superseded:body" => superseded.body = true,
            "superseded:state" => superseded.state = true,
            _ => {}
        }
    }
    Ok((times, superseded))
}
