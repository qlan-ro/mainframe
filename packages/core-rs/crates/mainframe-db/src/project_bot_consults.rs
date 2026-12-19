//! `project_bot_consults` (migration 53): one row per consult request, so a
//! retry under the same request id finds the chat the first attempt made.

use mainframe_types::time::now_iso8601;
use rusqlite::params;

use crate::DbError;
use crate::project_bots::{LIVE_CHAT, ProjectBotsRepository};

/// Where a consult request stands after `reserve_consult`.
#[derive(Debug, PartialEq, Eq)]
pub enum ConsultReservation {
    /// The request is recorded; `chat_id` is the chat bound to it, if any.
    Reserved { chat_id: Option<String> },
    /// The id was used before for a different question.
    Conflict,
    /// The request's chat was deleted or archived after it was made.
    Closed,
}

impl ProjectBotsRepository {
    /// Records `question` under `request_id` the first time and reports
    /// what an earlier attempt left.
    pub fn reserve_consult(
        &self,
        bot_id: &str,
        request_id: &str,
        question: &str,
    ) -> Result<ConsultReservation, DbError> {
        let db = self.connection();
        db.execute(
            "INSERT OR IGNORE INTO project_bot_consults (bot_id, request_id, question, created_at) \
             VALUES (?, ?, ?, ?)",
            params![bot_id, request_id, question, now_iso8601()],
        )?;
        let (stored, chat_id): (String, Option<String>) = db.query_row(
            "SELECT question, chat_id FROM project_bot_consults WHERE bot_id = ? AND request_id = ?",
            [bot_id, request_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        if stored != question {
            return Ok(ConsultReservation::Conflict);
        }
        if let Some(chat_id) = &chat_id {
            let live: bool =
                db.query_row(&format!("SELECT {LIVE_CHAT}"), [chat_id], |row| row.get(0))?;
            if !live {
                return Ok(ConsultReservation::Closed);
            }
        }
        Ok(ConsultReservation::Reserved { chat_id })
    }

    pub fn bind_consult(
        &self,
        bot_id: &str,
        request_id: &str,
        chat_id: &str,
    ) -> Result<(), DbError> {
        self.connection().execute(
            "UPDATE project_bot_consults SET chat_id = ? WHERE bot_id = ? AND request_id = ? \
             AND chat_id IS NULL",
            [chat_id, bot_id, request_id],
        )?;
        Ok(())
    }
}
