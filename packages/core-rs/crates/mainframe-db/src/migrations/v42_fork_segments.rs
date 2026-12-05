use std::collections::HashMap;

use rusqlite::Connection;

use crate::{DbError, chat_native_sessions};

pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    let mut statement = db.prepare(
        "WITH RECURSIVE lineage(id, depth) AS (
            SELECT chat.id, 0 FROM chats chat
            WHERE NOT EXISTS (SELECT 1 FROM chats parent WHERE parent.id = chat.parent_chat_id)
            UNION ALL
            SELECT chat.id, lineage.depth + 1
            FROM lineage JOIN chats chat ON chat.parent_chat_id = lineage.id
        ),
        copies AS (
            SELECT child.id AS segment_id, child.chat_id, child.ordinal, child.native_session_ref,
                   parent.id AS source_id, chat.parent_chat_id
            FROM chat_segments child
            JOIN chats chat ON chat.id = child.chat_id
            JOIN chat_segments parent ON parent.chat_id = chat.parent_chat_id
                AND parent.ordinal = child.ordinal AND parent.kind = child.kind
                AND parent.created_at = child.created_at AND parent.start_marker IS child.start_marker
            JOIN chat_native_sessions native ON native.id = child.native_session_ref
            WHERE native.borrowed_from_chat_id IS NULL
        )
        SELECT copy.segment_id, copy.chat_id, copy.source_id, copy.parent_chat_id
        FROM copies copy JOIN lineage ON lineage.id = copy.chat_id
        WHERE EXISTS (
            SELECT 1 FROM copies later WHERE later.native_session_ref = copy.native_session_ref
                AND later.ordinal > copy.ordinal
        )
        ORDER BY lineage.depth",
    )?;
    let repairs = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let mut rows = HashMap::new();
    for (segment, chat, source, parent) in repairs {
        repair(db, &mut rows, &segment, &chat, &source, &parent)?;
    }
    Ok(())
}

fn repair(
    db: &Connection,
    rows: &mut HashMap<(String, String), String>,
    segment: &str,
    chat: &str,
    source: &str,
    parent: &str,
) -> Result<(), DbError> {
    let source_ref: String = db.query_row(
        "SELECT native_session_ref FROM chat_segments WHERE id = ?",
        [source],
        |row| row.get(0),
    )?;
    let key = (chat.to_owned(), source_ref);
    if !rows.contains_key(&key) {
        let native = chat_native_sessions::get(db, &key.1)?
            .ok_or_else(|| DbError::Invariant("fork source native row is missing".into()))?;
        let owner = native.borrowed_from_chat_id.as_deref().unwrap_or(parent);
        let id = format!("ns_{}", nanoid::nanoid!());
        chat_native_sessions::insert_borrowed(db, &id, chat, owner, &native)?;
        rows.insert(key.clone(), id);
    }
    db.execute(
        "UPDATE chat_segments
        SET native_session_ref = ?1,
            end_bound_message_id = COALESCE(source.end_bound_message_id, source.last_message_id),
            end_bound_at = COALESCE(source.end_bound_at, source.closed_at)
        FROM chat_segments source
        WHERE chat_segments.id = ?2 AND source.id = ?3",
        rusqlite::params![rows[&key], segment, source],
    )?;
    Ok(())
}
