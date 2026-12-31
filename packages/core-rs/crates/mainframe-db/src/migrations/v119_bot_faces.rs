//! Migration 119: every bot gets one of the five faces.

use rusqlite::Connection;

use crate::DbError;
use crate::bot_faces::{Worn, next_face};
use crate::migrate::add_column_if_missing;

struct Bot {
    id: String,
    project_id: String,
    coordinator: bool,
    removed: bool,
}

/// Oldest first, as if each were made now. A removed bot takes a face but leaves it free for others.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    add_column_if_missing(
        db,
        "project_bots",
        "face",
        "ALTER TABLE project_bots ADD COLUMN face TEXT NOT NULL DEFAULT 'pip'",
    )?;
    let mut active: Vec<Worn> = Vec::new();
    for bot in bots(db)? {
        let face = next_face(&bot.project_id, bot.coordinator, &active);
        db.execute(
            "UPDATE project_bots SET face = ?2 WHERE id = ?1",
            [&*bot.id, face.as_str()],
        )?;
        if !bot.removed {
            active.push(Worn {
                project_id: bot.project_id,
                coordinator: bot.coordinator,
                face,
            });
        }
    }
    Ok(())
}

fn bots(db: &Connection) -> Result<Vec<Bot>, DbError> {
    let mut stmt = db.prepare(
        "SELECT id, project_id, coordinator, removed_at IS NOT NULL FROM project_bots
         ORDER BY removed_at IS NOT NULL, coordinator DESC, created_at, rowid",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(Bot {
            id: row.get(0)?,
            project_id: row.get(1)?,
            coordinator: row.get(2)?,
            removed: row.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}
