use mainframe_types::bot_face::BotFace;
use mainframe_types::chat::NO_PROJECT_ID;
use mainframe_types::time::now_iso8601;
use rusqlite::{OptionalExtension, params};
use serde::Serialize;

use crate::DbError;
use crate::project_bots::{LIVE_CHAT, ProjectBotsRepository};

#[derive(Debug, PartialEq, Eq)]
pub enum ConsultReservation {
    Reserved { chat_id: Option<String> },
    Accepted { chat_id: String },
    Conflict,
    Closed,
}

/// What one chat asks a bot. A retry must repeat every field.
#[derive(Debug, Clone, Copy)]
pub struct ConsultQuestion<'a> {
    /// The chat that asks.
    pub home: &'a str,
    /// The message in that chat the answer belongs under.
    pub message_id: Option<&'a str>,
    pub question: &'a str,
    pub draft: Option<&'a str>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeConsult {
    bot_id: String,
    name: String,
    face: BotFace,
    chat_id: String,
    question: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    message_id: Option<String>,
    request_id: String,
}

/// A question a chat asked a bot, whether or not its answer is still here.
pub struct AskedConsult {
    pub bot: String,
    pub question: String,
    /// The message in the asking chat the answer belongs under.
    pub message_id: Option<String>,
    /// The chat that holds the answer, or `None` once it was deleted.
    pub chat_id: Option<String>,
    pub asked_at: String,
}

impl ProjectBotsRepository {
    pub fn consult_origin(&self) -> Result<String, DbError> {
        Ok(self.connection().query_row(
            "SELECT id FROM project_consult_origin WHERE singleton = 1",
            [],
            |row| row.get(0),
        )?)
    }

    pub fn current_home(&self, project: &str, home: &str) -> Result<bool, DbError> {
        Ok(self.connection().query_row(
            "SELECT EXISTS(SELECT 1 FROM project_bots b JOIN chats c ON c.id = b.chat_id
                WHERE b.project_id = ?1 AND c.project_id = ?1 AND b.chat_id = ?2
                AND b.coordinator = 1 AND b.removed_at IS NULL AND c.deleted_at IS NULL AND c.status <> 'archived')",
            [project, home],
            |row| row.get(0),
        )?)
    }

    /// Whether `chat` is one of the user's own saved chats of `project`,
    /// archived ones included. Its consults can be read back.
    pub fn keeps_consults(&self, project: &str, chat: &str) -> Result<bool, DbError> {
        Ok(self.connection().query_row(
            "SELECT EXISTS(SELECT 1 FROM chats c WHERE c.id = ?2 AND c.project_id = ?1
                AND c.temporary = 0 AND c.deleted_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM shared_bot_sessions s WHERE s.chat_id = c.id))",
            [project, chat],
            |row| row.get(0),
        )?)
    }

    /// Whether the user can ask a bot from `chat`: it also still takes messages.
    pub fn can_ask(&self, project: &str, chat: &str) -> Result<bool, DbError> {
        let open: bool = self.connection().query_row(
            &format!(
                "SELECT {LIVE_CHAT}
                 AND NOT EXISTS (SELECT 1 FROM session_moves m WHERE m.chat_id = ?1)"
            ),
            [chat],
            |row| row.get(0),
        )?;
        Ok(open && self.keeps_consults(project, chat)? && self.removed_bot(chat)?.is_none())
    }

    /// What was asked from `home`, which may have been archived since.
    pub fn consults(&self, project: &str, home: &str) -> Result<Vec<HomeConsult>, DbError> {
        let mut stmt = self.connection().prepare(
            "SELECT r.bot_id, r.bot_name, r.chat_id, r.question, r.message_id,
             r.request_id, b.face FROM project_bot_consults r
             JOIN project_bots b ON b.id = r.bot_id JOIN chats c ON c.id = r.chat_id
             WHERE b.project_id = c.project_id AND c.project_id IN (?1, ?3)
             AND r.home_chat_id = ?2
             AND r.accepted_at IS NOT NULL AND c.deleted_at IS NULL AND c.status <> 'archived'
             ORDER BY r.created_at DESC, r.rowid DESC",
        )?;
        Ok(stmt
            .query_map([project, home, NO_PROJECT_ID], |row| {
                let face: String = row.get(6)?;
                Ok(HomeConsult {
                    bot_id: row.get(0)?,
                    name: row.get(1)?,
                    face: BotFace::parse(&face).unwrap_or_default(),
                    chat_id: row.get(2)?,
                    question: row.get(3)?,
                    message_id: row.get(4)?,
                    request_id: row.get(5)?,
                })
            })?
            .collect::<Result<_, _>>()?)
    }

    /// Everything `chat` asked this worker's bots, oldest first.
    pub fn asked_from(&self, chat: &str) -> Result<Vec<AskedConsult>, DbError> {
        let mut stmt = self.connection().prepare(
            "SELECT COALESCE(r.bot_name, b.name), r.question, r.message_id, c.id, r.created_at
             FROM project_bot_consults r JOIN project_bots b ON b.id = r.bot_id
             LEFT JOIN chats c ON c.id = r.chat_id AND c.deleted_at IS NULL
             WHERE r.home_chat_id = ?1 AND r.accepted_at IS NOT NULL
             ORDER BY r.created_at, r.rowid",
        )?;
        let rows = stmt.query_map([chat], |row| {
            Ok(AskedConsult {
                bot: row.get(0)?,
                question: row.get(1)?,
                message_id: row.get(2)?,
                chat_id: row.get(3)?,
                asked_at: row.get(4)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn consult_reserved(&self, bot_id: &str, request_id: &str) -> Result<bool, DbError> {
        Ok(self.connection().query_row(
            "SELECT EXISTS(SELECT 1 FROM project_bot_consults
             WHERE bot_id = ?1 AND request_id = ?2)",
            [bot_id, request_id],
            |row| row.get(0),
        )?)
    }

    /// The message this consult's first try named, or `asked` when there was none.
    pub fn consult_message(
        &self,
        bot_id: &str,
        request_id: &str,
        asked: Option<String>,
    ) -> Result<Option<String>, DbError> {
        let first = self
            .connection()
            .query_row(
                "SELECT message_id FROM project_bot_consults
                 WHERE bot_id = ?1 AND request_id = ?2",
                [bot_id, request_id],
                |row| row.get(0),
            )
            .optional()?;
        Ok(first.unwrap_or(asked))
    }

    pub fn reserve_consult(
        &self,
        bot_id: &str,
        request_id: &str,
        asked: &ConsultQuestion<'_>,
    ) -> Result<ConsultReservation, DbError> {
        let ConsultQuestion {
            home,
            message_id,
            question,
            draft,
        } = *asked;
        let db = self.connection();
        db.execute(
            "INSERT OR IGNORE INTO project_bot_consults
             (bot_id, request_id, home_chat_id, question, draft_ref, message_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
            params![
                bot_id,
                request_id,
                home,
                question,
                draft,
                message_id,
                now_iso8601()
            ],
        )?;
        let (matches, chat_id, closed, accepted): (bool, Option<String>, bool, bool) = db
            .query_row(
                "SELECT home_chat_id IS ?3 AND question = ?4 AND draft_ref IS ?5
                        AND message_id IS ?6,
                    chat_id, bot_name IS NOT NULL AND chat_id IS NULL, accepted_at IS NOT NULL
             FROM project_bot_consults WHERE bot_id = ?1 AND request_id = ?2",
                params![bot_id, request_id, home, question, draft, message_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )?;
        if !matches {
            return Ok(ConsultReservation::Conflict);
        }
        if closed {
            return Ok(ConsultReservation::Closed);
        }
        if let Some(id) = &chat_id {
            let live: bool =
                db.query_row(&format!("SELECT {LIVE_CHAT}"), [id], |row| row.get(0))?;
            if !live {
                return Ok(ConsultReservation::Closed);
            }
            if accepted {
                return Ok(ConsultReservation::Accepted {
                    chat_id: id.clone(),
                });
            }
        }
        Ok(ConsultReservation::Reserved { chat_id })
    }

    pub fn accept_consult(&self, chat_id: &str) -> Result<(), DbError> {
        self.connection().execute(
            "UPDATE project_bot_consults SET accepted_at = ? WHERE chat_id = ? AND accepted_at IS NULL",
            params![now_iso8601(), chat_id],
        )?;
        Ok(())
    }

    pub fn bind_consult(
        &self,
        bot_id: &str,
        request_id: &str,
        chat_id: &str,
    ) -> Result<(), DbError> {
        let changed = self.connection().execute(
            "UPDATE project_bot_consults SET chat_id = ?3,
             bot_name = (SELECT name FROM project_bots WHERE id = ?1)
             WHERE bot_id = ?1 AND request_id = ?2 AND chat_id IS NULL AND bot_name IS NULL",
            [bot_id, request_id, chat_id],
        )?;
        if changed != 1 {
            return Err(DbError::Invalid(
                "This consult is no longer available.".into(),
            ));
        }
        Ok(())
    }
}
