//! What members and turns read back from a shared bot's conversations.

use mainframe_types::project_bots::TurnInstructions;
use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, params};

use super::{SharedBotDefinition, SharedKind, SharedSession};
use crate::DbError;

const VISIBLE: &str = "SELECT s.id, s.membership_id, s.kind, s.updated_at, s.chat_id, c.title
     FROM shared_bot_sessions s JOIN chats c ON c.id = s.chat_id
     WHERE s.bot_id = ?1 AND c.deleted_at IS NULL AND c.status <> 'archived'
     AND EXISTS (SELECT 1 FROM shared_bot_requests r
         WHERE r.session_id = s.id AND r.accepted_at IS NOT NULL)";

fn visible_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<(SharedSession, String)> {
    let kind: String = row.get(2)?;
    Ok((
        SharedSession {
            id: row.get(0)?,
            membership_id: row.get(1)?,
            kind: SharedKind::parse(&kind),
            title: row.get(5)?,
            updated_at: row.get(3)?,
        },
        row.get(4)?,
    ))
}

/// Every conversation of the bot that has an accepted question and the chat
/// behind it, newest first.
pub fn sessions(db: &Connection, bot_id: &str) -> Result<Vec<(SharedSession, String)>, DbError> {
    let mut stmt = db.prepare(&format!(
        "{VISIBLE} ORDER BY s.updated_at DESC, s.rowid DESC"
    ))?;
    let rows = stmt.query_map([bot_id], visible_row)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// The member and the chat of every conversation that has one, also those no member sees.
pub fn bound_chats(db: &Connection, bot_id: &str) -> Result<Vec<(String, String)>, DbError> {
    let mut stmt = db.prepare(
        "SELECT membership_id, chat_id FROM shared_bot_sessions
         WHERE bot_id = ?1 AND chat_id IS NOT NULL",
    )?;
    let rows = stmt.query_map([bot_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

/// One visible conversation and the chat behind it.
pub fn session(
    db: &Connection,
    bot_id: &str,
    id: &str,
) -> Result<Option<(SharedSession, String)>, DbError> {
    Ok(db
        .query_row(
            &format!("{VISIBLE} AND s.id = ?2"),
            [bot_id, id],
            visible_row,
        )
        .optional()?)
}

pub fn save_definition(db: &Connection, definition: &SharedBotDefinition) -> Result<(), DbError> {
    db.execute(
        "INSERT INTO shared_bot_definitions
         (bot_id, name, instructions, project_instructions, knowledge, skills, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) ON CONFLICT(bot_id) DO UPDATE SET
         name = ?2, instructions = ?3, project_instructions = ?4, knowledge = ?5, skills = ?6,
         updated_at = ?7",
        params![
            definition.bot_id,
            definition.name,
            definition.instructions,
            definition.project_instructions,
            serde_json::to_string(&definition.knowledge)?,
            serde_json::to_string(&definition.skills)?,
            now_iso8601()
        ],
    )?;
    Ok(())
}

/// What a turn of `chat_id` reads when it is a shared bot's conversation.
pub fn turn_instructions(
    db: &Connection,
    chat_id: &str,
) -> Result<Option<TurnInstructions>, DbError> {
    Ok(db
        .query_row(
            "SELECT d.name, d.instructions, d.project_instructions, d.knowledge, s.kind, d.skills
             FROM shared_bot_sessions s JOIN shared_bot_definitions d ON d.bot_id = s.bot_id
             WHERE s.chat_id = ?",
            [chat_id],
            |row| {
                let knowledge: String = row.get(3)?;
                let kind: String = row.get(4)?;
                let skills: String = row.get(5)?;
                Ok(TurnInstructions {
                    bot_name: row.get(0)?,
                    bot: row.get(1)?,
                    project: row.get(2)?,
                    personal: None,
                    consult: SharedKind::parse(&kind) == SharedKind::Consult,
                    knowledge: serde_json::from_str(&knowledge).unwrap_or_default(),
                    shared: true,
                    skills: serde_json::from_str(&skills).unwrap_or_default(),
                    memory: String::new(),
                    linked: false,
                    asked_from: None,
                })
            },
        )
        .optional()?)
}
