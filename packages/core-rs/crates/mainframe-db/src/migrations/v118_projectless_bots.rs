//! A bot that was listed in every project becomes one bot without a project.

use mainframe_types::chat::NO_PROJECT_ID;
use rusqlite::Connection;

use crate::DbError;

/// The bot takes its definition's id. A project's copy with a chat or a question stays readable as a removed bot.
/// Dropping `personal_bots` deletes the rows that still name it, so `personal_id` goes first.
pub(super) fn up(db: &Connection) -> Result<(), DbError> {
    db.execute(
        "INSERT OR IGNORE INTO project_bots (id, project_id, name, instructions, skills, delegation,
            adapter_id, model, created_at, memory, removed_at)
         SELECT id, ?1, name, instructions, skills, delegation, adapter_id, model, created_at,
            memory, removed_at FROM personal_bots WHERE removed_at IS NULL",
        [NO_PROJECT_ID],
    )?;
    db.execute_batch(
        "UPDATE OR IGNORE project_handoff_proposals SET bot_id =
            (SELECT personal_id FROM project_bots b WHERE b.id = bot_id)
         WHERE bot_id IN (SELECT b.id FROM project_bots b JOIN personal_bots p
                ON p.id = b.personal_id AND p.removed_at IS NULL)
            AND NOT EXISTS (SELECT 1 FROM project_bot_consults r
                WHERE r.bot_id = project_handoff_proposals.bot_id
                AND r.request_id = 'handoff:' || project_handoff_proposals.id);
         UPDATE project_handoff_proposals SET status = 'declined',
            decided_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE status = 'approved'
            AND bot_id IN (SELECT id FROM project_bots WHERE personal_id IS NOT NULL)
            AND NOT EXISTS (SELECT 1 FROM project_bot_consults r
                WHERE r.bot_id = project_handoff_proposals.bot_id AND r.accepted_at IS NOT NULL
                AND r.request_id = 'handoff:' || project_handoff_proposals.id);
         DELETE FROM project_bots WHERE personal_id IS NOT NULL AND chat_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM project_bot_consults r WHERE r.bot_id = project_bots.id);
         UPDATE project_bots SET removed_at = COALESCE(removed_at,
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE personal_id IS NOT NULL;
         DROP INDEX IF EXISTS idx_project_bots_personal;
         ALTER TABLE project_bots DROP COLUMN personal_id;
         DROP TABLE personal_bots;",
    )?;
    Ok(())
}
