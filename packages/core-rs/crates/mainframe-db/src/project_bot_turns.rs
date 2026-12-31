//! What a turn of a bot's chat is told before the person's text.

use mainframe_types::asked_from::AskedFrom;
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::project_bots::TurnInstructions;
use rusqlite::{OptionalExtension, Row};

use crate::projects::EFFECTIVE_PATH_SQL;
use crate::{DbError, ProjectBotsRepository};

/// The bot of chat `?1`: its direct conversation, one of its consults, or a
/// chat an older version started for a handoff from Home. `?2` is the project
/// it follows in place of its own.
const TURN: &str = "SELECT b.name, b.instructions, COALESCE(b.coordinator AND b.chat_id = ?1, 0), \
     COALESCE(s.project_instructions, ''), COALESCE(s.my_instructions, ''), \
     COALESCE(b.chat_id = ?1, 0), b.skills, b.memory, projects.cloud_project_id IS NOT NULL \
     FROM project_bots b LEFT JOIN projects ON projects.id = COALESCE(?2, b.project_id) \
     LEFT JOIN project_bot_settings s ON s.project_id = projects.id \
     WHERE b.chat_id = ?1 OR b.id = (SELECT bot_id FROM project_bot_consults \
     WHERE chat_id = ?1) OR b.id = (SELECT x.id FROM assistant_handoffs h \
     JOIN project_bots x ON x.project_id = h.project_id AND x.coordinator = 1 \
     AND x.removed_at IS NULL WHERE h.chat_id = ?1) LIMIT 1";

fn row_to_turn(row: &Row<'_>) -> rusqlite::Result<TurnInstructions> {
    let personal: bool = row.get(2)?;
    let direct: bool = row.get(5)?;
    let skills: String = row.get(6)?;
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
        asked_from: None,
    })
}

impl ProjectBotsRepository {
    /// What a turn of `chat_id` is told, when it is a bot's chat. A bot
    /// without a project follows the project of the chat that asked it.
    pub fn turn_instructions(&self, chat_id: &str) -> Result<Option<TurnInstructions>, DbError> {
        let (project, asked_from) = self.asking_chat(chat_id)?.unzip();
        let turn = self
            .connection()
            .query_row(TURN, (chat_id, project), row_to_turn)
            .optional()?;
        let Some(mut turn) = turn else {
            return Ok(None);
        };
        turn.asked_from = asked_from;
        if turn.personal.is_some() {
            turn.bot = self.with_remote_specialists(chat_id, turn.bot)?;
        }
        Ok(Some(turn))
    }

    /// The project and place of the chat that asked a bot without a project in
    /// `consult`. The personal assistant's folder is left out: a question from
    /// another worker comes through that chat, and nobody works there.
    fn asking_chat(&self, consult: &str) -> Result<Option<(String, AskedFrom)>, DbError> {
        let asking = self.connection().query_row(
            &format!(
                "SELECT a.project_id, CASE WHEN projects.id <> ?2 THEN projects.name END, \
                 CASE WHEN home.id IS NULL THEN COALESCE(a.worktree_path, a.bound_project_path, \
                 a.scratch_path, {EFFECTIVE_PATH_SQL}) END \
                 FROM project_bot_consults c \
                 JOIN project_bots b ON b.id = c.bot_id AND b.project_id = ?2 \
                 JOIN chats a ON a.id = c.home_chat_id \
                 LEFT JOIN projects ON projects.id = a.project_id \
                 LEFT JOIN project_bots home ON home.chat_id = a.id AND home.project_id = ?2 \
                 AND home.coordinator = 1 WHERE c.chat_id = ?1"
            ),
            [consult, NO_PROJECT_ID],
            |row| {
                let place = AskedFrom {
                    project: row.get(1)?,
                    folder: row.get(2)?,
                };
                Ok((row.get(0)?, place))
            },
        );
        Ok(asking.optional()?)
    }
}
