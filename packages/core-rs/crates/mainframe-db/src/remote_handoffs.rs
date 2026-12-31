//! `remote_handoff_proposals` (migration 83): what a Home's coordinator
//! proposes to ask a specialist on another of the person's workers. This
//! worker can't reach that one: the person's app starts the question there
//! and reports the chat it runs in.

use mainframe_types::project_bots::RemoteSpecialist;
use mainframe_types::time::now_iso8601;
use rusqlite::{OptionalExtension, Row, params};

use crate::DbError;
use crate::project_bots::ProjectBotsRepository;
use crate::project_handoffs::{HandoffElsewhere, HandoffProposal, HandoffStatus};

/// Settings category, by Home chat: the specialists its app last named.
const SPECIALISTS: &str = "coordinatorRemoteSpecialists";
const MAX_SPECIALISTS: usize = 50;

const SELECT: &str = "SELECT id, bot_id, name, question, status, home_chat_id, chat_id,
    message_id, worker_id, worker_name, project_id, remote_home_id FROM remote_handoff_proposals";

fn row_to_proposal(row: &Row<'_>) -> rusqlite::Result<HandoffProposal> {
    let status: String = row.get(4)?;
    Ok(HandoffProposal {
        id: row.get(0)?,
        bot_id: row.get(1)?,
        name: row.get(2)?,
        face: None,
        question: row.get(3)?,
        status: HandoffStatus::parse(&status),
        home_chat_id: row.get(5)?,
        chat_id: row.get(6)?,
        message_id: row.get(7)?,
        elsewhere: Some(HandoffElsewhere {
            worker_id: row.get(8)?,
            worker_name: row.get(9)?,
            project_id: row.get(10)?,
            home_chat_id: row.get(11)?,
        }),
    })
}

impl ProjectBotsRepository {
    /// Keeps the specialists on other workers that `home`'s coordinator may
    /// propose. Any other chat's are ignored.
    pub fn set_remote_specialists(
        &self,
        home: &str,
        specialists: &[RemoteSpecialist],
    ) -> Result<(), DbError> {
        if self.home_project(home)?.is_none() {
            return Ok(());
        }
        let valid = specialists.iter().filter(|bot| bot.is_valid());
        let kept: Vec<_> = valid.take(MAX_SPECIALISTS).collect();
        self.settings_store()
            .set(SPECIALISTS, home, &serde_json::to_string(&kept)?)
    }

    pub fn remote_specialists(&self, home: &str) -> Result<Vec<RemoteSpecialist>, DbError> {
        let stored = self.settings_store().get(SPECIALISTS, home)?;
        Ok(stored
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default())
    }

    /// Records the proposal, or returns the same pending one again.
    pub fn propose_remote_handoff(
        &self,
        home: &str,
        bot: &RemoteSpecialist,
        question: &str,
    ) -> Result<HandoffProposal, DbError> {
        let db = self.connection();
        db.execute(
            "INSERT OR IGNORE INTO remote_handoff_proposals (id, home_chat_id, worker_id,
             worker_name, project_id, bot_id, name, question, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                nanoid::nanoid!(),
                home,
                bot.worker_id,
                bot.worker_name,
                bot.project_id,
                bot.bot_id,
                bot.name,
                question,
                now_iso8601()
            ],
        )?;
        Ok(db.query_row(
            &format!(
                "{SELECT} WHERE home_chat_id = ? AND worker_id = ? AND bot_id = ?
                 AND question = ? AND status = 'pending'"
            ),
            [home, &bot.worker_id, &bot.bot_id, question],
            row_to_proposal,
        )?)
    }

    pub(crate) fn remote_handoffs(&self, home: &str) -> Result<Vec<HandoffProposal>, DbError> {
        let mut stmt = self.connection().prepare(&format!(
            "{SELECT} WHERE home_chat_id = ? ORDER BY created_at, rowid"
        ))?;
        Ok(stmt
            .query_map([home], row_to_proposal)?
            .collect::<Result<_, _>>()?)
    }

    pub(crate) fn remote_handoff(&self, id: &str) -> Result<Option<HandoffProposal>, DbError> {
        Ok(self
            .connection()
            .query_row(&format!("{SELECT} WHERE id = ?"), [id], row_to_proposal)
            .optional()?)
    }

    /// Approves the proposal for the Home `remote_home` on its worker. A
    /// repeated approval keeps the first one's Home and message, so every
    /// try sends the same request.
    pub fn approve_remote_handoff(
        &self,
        id: &str,
        remote_home: &str,
        message_id: Option<&str>,
    ) -> Result<(), DbError> {
        self.connection().execute(
            "UPDATE remote_handoff_proposals SET status = 'approved', remote_home_id = ?2,
             message_id = ?3, decided_at = ?4 WHERE id = ?1 AND status = 'pending'",
            params![id, remote_home, message_id, now_iso8601()],
        )?;
        Ok(())
    }

    /// The chat an approved proposal runs in. What ran wins over a decline
    /// that crossed it.
    pub fn start_remote_handoff(&self, id: &str, chat_id: &str) -> Result<(), DbError> {
        self.connection().execute(
            "UPDATE remote_handoff_proposals SET status = 'approved', chat_id = ?2
             WHERE id = ?1 AND chat_id IS NULL AND remote_home_id IS NOT NULL",
            [id, chat_id],
        )?;
        Ok(())
    }

    pub fn decline_remote_handoff(&self, id: &str) -> Result<(), DbError> {
        self.connection().execute(
            "UPDATE remote_handoff_proposals SET status = 'declined', decided_at = ?2
             WHERE id = ?1 AND chat_id IS NULL AND status <> 'declined'",
            [id, &now_iso8601()],
        )?;
        Ok(())
    }

    /// `instructions` of the coordinator in `home`, and whom it can propose on other workers.
    pub(crate) fn with_remote_specialists(
        &self,
        home: &str,
        instructions: String,
    ) -> Result<String, DbError> {
        let names: Vec<String> = (self.remote_specialists(home)?.iter())
            .map(|bot| format!("- {} (worker: {})", bot.name, bot.worker_name))
            .collect();
        if names.is_empty() {
            return Ok(instructions);
        }
        Ok(format!(
            "{instructions}\n\nThe user's specialists on their other workers, which \
             handoff_propose also takes:\n{}",
            names.join("\n")
        ))
    }
}
