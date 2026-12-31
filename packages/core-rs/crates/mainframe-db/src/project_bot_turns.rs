//! What a turn of a bot's chat is told before the person's text.

use mainframe_types::asked_from::AskedFrom;
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::TurnInstructions;
use rusqlite::OptionalExtension;

use crate::projects::EFFECTIVE_PATH_SQL;
use crate::{DbError, ProjectBotsRepository};

impl ProjectBotsRepository {
    /// What a turn of `chat_id` is told, when it is a bot's direct
    /// conversation, one of its consults, or a chat an older version started
    /// for a handoff from Home. A bot without a project follows the project of
    /// the chat that asked it.
    pub fn turn_instructions(&self, chat_id: &str) -> Result<Option<TurnInstructions>, DbError> {
        let turn = self
            .connection()
            .query_row(
                &format!("SELECT b.name, b.instructions, COALESCE(b.coordinator AND b.chat_id = ?1, 0), \
                 COALESCE(s.project_instructions, ''), COALESCE(s.my_instructions, ''), \
                 COALESCE(b.chat_id = ?1, 0), b.skills, b.memory, \
                 projects.cloud_project_id IS NOT NULL, a.id IS NOT NULL, \
                 CASE WHEN projects.id <> ?2 THEN projects.name END, \
                 COALESCE(a.worktree_path, a.bound_project_path, a.scratch_path, {EFFECTIVE_PATH_SQL}) \
                 FROM project_bots b LEFT JOIN chats a ON b.project_id = ?2 AND a.id = \
                 (SELECT home_chat_id FROM project_bot_consults WHERE chat_id = ?1) \
                 LEFT JOIN projects ON projects.id = COALESCE(a.project_id, b.project_id) \
                 LEFT JOIN project_bot_settings s ON s.project_id = projects.id \
                 WHERE b.chat_id = ?1 OR b.id = (SELECT bot_id FROM project_bot_consults \
                 WHERE chat_id = ?1) OR b.id = (SELECT x.id FROM assistant_handoffs h \
                 JOIN project_bots x ON x.project_id = h.project_id AND x.coordinator = 1 \
                 AND x.removed_at IS NULL WHERE h.chat_id = ?1) LIMIT 1"),
                [chat_id, NO_PROJECT_ID],
                |row| {
                    let personal: bool = row.get(2)?;
                    let direct: bool = row.get(5)?;
                    let skills: String = row.get(6)?;
                    let asked: bool = row.get(9)?;
                    let place = AskedFrom {
                        project: row.get(10)?,
                        folder: row.get(11)?,
                    };
                    Ok(TurnInstructions {
                        bot_name: row.get(0)?,
                        bot: row.get(1)?,
                        project: row.get(3)?,
                        personal: personal.then(|| row.get(4)).transpose()?,
                        consult: !direct,
                        knowledge: Vec::new(),
                        shared: false,
                        skills: serde_json::from_str(&skills).unwrap_or_default(),
                        memory: row.get(7)?,
                        linked: row.get(8)?,
                        asked_from: asked.then_some(place),
                    })
                },
            )
            .optional()?;
        let Some(mut turn) = turn else {
            return Ok(None);
        };
        if turn.personal.is_some() {
            turn.bot = self.with_remote_specialists(chat_id, turn.bot)?;
        }
        Ok(Some(turn))
    }
}
