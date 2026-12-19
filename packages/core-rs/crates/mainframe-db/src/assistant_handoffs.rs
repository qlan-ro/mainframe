//! `assistant_handoffs` (migration 58): what the personal assistant's
//! conversation handed to a project coordinator, and the project chat it runs in.

use mainframe_types::time::now_iso8601;
use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::DbError;
use crate::project_bot_consults::ConsultReservation;
use crate::project_bots::{LIVE_CHAT, ProjectBotsRepository};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HandoffMode {
    Ask,
    Continue,
    Delegate,
}

impl HandoffMode {
    fn as_str(self) -> &'static str {
        match self {
            Self::Ask => "ask",
            Self::Continue => "continue",
            Self::Delegate => "delegate",
        }
    }

    fn parse(value: &str) -> Self {
        match value {
            "continue" => Self::Continue,
            "delegate" => Self::Delegate,
            _ => Self::Ask,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantHandoff {
    pub project_id: String,
    pub project_name: String,
    pub bot_name: String,
    pub chat_id: String,
    pub mode: HandoffMode,
    pub text: String,
}

impl ProjectBotsRepository {
    /// Accepted handoffs of the assistant conversation `home`, newest first.
    pub fn assistant_handoffs(&self, home: &str) -> Result<Vec<AssistantHandoff>, DbError> {
        let mut stmt = self.connection().prepare(
            "SELECT h.project_id, p.name, h.bot_name, h.chat_id, h.mode, h.text
             FROM assistant_handoffs h JOIN projects p ON p.id = h.project_id
             JOIN chats c ON c.id = h.chat_id
             WHERE h.home_chat_id = ?1 AND h.accepted_at IS NOT NULL AND c.project_id = h.project_id
             AND c.deleted_at IS NULL AND c.status <> 'archived'
             ORDER BY h.created_at DESC, h.rowid DESC",
        )?;
        Ok(stmt
            .query_map([home], |row| {
                Ok(AssistantHandoff {
                    project_id: row.get(0)?,
                    project_name: row.get(1)?,
                    bot_name: row.get(2)?,
                    chat_id: row.get(3)?,
                    mode: HandoffMode::parse(&row.get::<_, String>(4)?),
                    text: row.get(5)?,
                })
            })?
            .collect::<Result<_, _>>()?)
    }

    pub fn reserve_handoff(
        &self,
        request_id: &str,
        home: &str,
        project: &str,
        mode: HandoffMode,
        text: &str,
    ) -> Result<ConsultReservation, DbError> {
        let db = self.connection();
        db.execute(
            "INSERT OR IGNORE INTO assistant_handoffs
             (request_id, home_chat_id, project_id, mode, text, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            params![request_id, home, project, mode.as_str(), text, now_iso8601()],
        )?;
        let (matches, chat_id, closed, accepted): (bool, Option<String>, bool, bool) = db
            .query_row(
                "SELECT home_chat_id = ?2 AND project_id = ?3 AND mode = ?4 AND text = ?5,
                    chat_id, bot_name IS NOT NULL AND chat_id IS NULL, accepted_at IS NOT NULL
                 FROM assistant_handoffs WHERE request_id = ?1",
                params![request_id, home, project, mode.as_str(), text],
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

    pub fn bind_handoff(
        &self,
        request_id: &str,
        chat_id: &str,
        bot_name: &str,
    ) -> Result<(), DbError> {
        let changed = self.connection().execute(
            "UPDATE assistant_handoffs SET chat_id = ?2, bot_name = ?3
             WHERE request_id = ?1 AND chat_id IS NULL AND bot_name IS NULL",
            [request_id, chat_id, bot_name],
        )?;
        if changed != 1 {
            return Err(DbError::Invalid(
                "This handoff is no longer available.".into(),
            ));
        }
        Ok(())
    }

    pub fn accept_handoff(&self, request_id: &str) -> Result<(), DbError> {
        self.connection().execute(
            "UPDATE assistant_handoffs SET accepted_at = ?2 WHERE request_id = ?1 AND accepted_at IS NULL",
            params![request_id, now_iso8601()],
        )?;
        Ok(())
    }
}
