//! Sessions an agent started, for the rule that archives them once they are over.

use mainframe_types::adapter::{DetectedPr, DetectedPrSource};
use rusqlite::Connection;

use crate::DbError;

/// Unpinned sessions an agent started in which nothing happened since `cutoff`, oldest first.
/// What may still be open in them is the caller's to check.
pub fn untouched_since(db: &Connection, cutoff: &str) -> Result<Vec<String>, DbError> {
    let mut stmt = db.prepare(
        "SELECT id FROM chats
         WHERE created_by_chat_id IS NOT NULL AND parent_chat_id IS NULL
           AND automation_run_id IS NULL AND temporary = 0 AND COALESCE(pinned, 0) = 0
           AND status <> 'archived' AND deleted_at IS NULL
           AND max(julianday(updated_at),
                   julianday(COALESCE(last_written_at, updated_at)),
                   julianday(COALESCE(restored_at, updated_at))) <= julianday(?1)
         ORDER BY updated_at",
    )?;
    let ids = stmt.query_map([cutoff], |row| row.get(0))?;
    Ok(ids.collect::<Result<_, _>>()?)
}

/// The pull requests `chat_id` and the tasks it delegated, at any depth, created.
pub fn created_prs(db: &Connection, chat_id: &str) -> Result<Vec<DetectedPr>, DbError> {
    let mut stmt = db.prepare(
        "WITH RECURSIVE tree(id) AS (
           SELECT ?1
           UNION SELECT c.id FROM chats c JOIN tree ON c.parent_chat_id = tree.id
             WHERE c.created_by_chat_id = c.parent_chat_id AND c.deleted_at IS NULL
         ) SELECT detected_prs FROM chats JOIN tree USING (id) WHERE detected_prs IS NOT NULL",
    )?;
    let mut created: Vec<DetectedPr> = Vec::new();
    for stored in stmt.query_map([chat_id], |row| row.get::<_, String>(0))? {
        for pr in serde_json::from_str::<Vec<DetectedPr>>(&stored?)? {
            if pr.source == DetectedPrSource::Created && created.iter().all(|p| p.url != pr.url) {
                created.push(pr);
            }
        }
    }
    Ok(created)
}
