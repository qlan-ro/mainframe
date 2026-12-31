//! `project_handoff_proposals` (migration 59): questions a Home's coordinator
//! proposes for one of the person's private specialists. A proposal never
//! runs anything; the member approves it once or declines it in Home.

use mainframe_types::bot_face::BotFace;
use mainframe_types::time::now_iso8601;
use rusqlite::{OptionalExtension, Row, params};
use serde::Serialize;

use crate::DbError;
use crate::project_bots::{LIVE_CHAT, ProjectBotsRepository};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum HandoffStatus {
    Pending,
    Approved,
    Declined,
}

impl HandoffStatus {
    pub(crate) fn parse(raw: &str) -> Self {
        match raw {
            "approved" => Self::Approved,
            "declined" => Self::Declined,
            _ => Self::Pending,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffProposal {
    pub id: String,
    pub bot_id: String,
    pub name: String,
    /// Only its own worker knows the face of a bot that lives elsewhere.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub face: Option<BotFace>,
    pub question: String,
    pub status: HandoffStatus,
    /// The consult an approval started.
    pub chat_id: Option<String>,
    /// The message that consult's answer belongs under.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message_id: Option<String>,
    #[serde(skip)]
    pub home_chat_id: String,
    /// Where its bot lives, when that is another worker.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub elsewhere: Option<HandoffElsewhere>,
}

/// The bot's worker and project there, as the person's app names them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoffElsewhere {
    pub worker_id: String,
    pub worker_name: String,
    pub project_id: String,
    /// The Home there an approval named. Every try sends the question from it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub home_chat_id: Option<String>,
}

/// The consult request id an approved proposal runs under, so a retried
/// approval reuses its consult instead of starting another.
#[must_use]
pub fn handoff_request_id(proposal_id: &str) -> String {
    format!("handoff:{proposal_id}")
}

/// An approved `project_handoff_proposals` row that no consult runs for.
pub(crate) const UNSTARTED: &str = "status = 'approved' AND NOT EXISTS (
    SELECT 1 FROM project_bot_consults r WHERE r.bot_id = project_handoff_proposals.bot_id
        AND r.request_id = 'handoff:' || project_handoff_proposals.id
        AND r.accepted_at IS NOT NULL)";

const SELECT: &str = "SELECT h.id, h.bot_id, b.name, h.question, h.status, h.home_chat_id,
    r.chat_id, r.message_id, b.face
    FROM project_handoff_proposals h JOIN project_bots b ON b.id = h.bot_id
    LEFT JOIN project_bot_consults r ON r.bot_id = h.bot_id
        AND r.request_id = 'handoff:' || h.id AND r.accepted_at IS NOT NULL";

fn row_to_proposal(row: &Row<'_>) -> rusqlite::Result<HandoffProposal> {
    let status: String = row.get(4)?;
    let face: String = row.get(8)?;
    Ok(HandoffProposal {
        id: row.get(0)?,
        bot_id: row.get(1)?,
        name: row.get(2)?,
        face: BotFace::parse(&face),
        question: row.get(3)?,
        status: HandoffStatus::parse(&status),
        home_chat_id: row.get(5)?,
        chat_id: row.get(6)?,
        message_id: row.get(7)?,
        elsewhere: None,
    })
}

impl ProjectBotsRepository {
    /// The project whose current, live Home is `chat_id`.
    pub fn home_project(&self, chat_id: &str) -> Result<Option<String>, DbError> {
        Ok(self
            .connection()
            .query_row(
                &format!(
                    "SELECT b.project_id FROM project_bots b JOIN chats c ON c.id = b.chat_id
                     WHERE b.chat_id = ?1 AND b.coordinator = 1 AND b.removed_at IS NULL
                     AND c.project_id = b.project_id
                     AND {LIVE_CHAT}"
                ),
                [chat_id],
                |row| row.get(0),
            )
            .optional()?)
    }

    pub fn pending_handoffs(&self, home: &str) -> Result<i64, DbError> {
        Ok(self.connection().query_row(
            "SELECT (SELECT COUNT(*) FROM project_handoff_proposals
                     WHERE home_chat_id = ?1 AND status = 'pending')
                  + (SELECT COUNT(*) FROM remote_handoff_proposals
                     WHERE home_chat_id = ?1 AND status = 'pending')",
            [home],
            |row| row.get(0),
        )?)
    }

    /// Records the proposal, or returns the same pending one again.
    pub fn propose_handoff(
        &self,
        home: &str,
        bot_id: &str,
        question: &str,
    ) -> Result<HandoffProposal, DbError> {
        let db = self.connection();
        db.execute(
            "INSERT OR IGNORE INTO project_handoff_proposals
             (id, bot_id, home_chat_id, question, created_at) VALUES (?, ?, ?, ?, ?)",
            params![nanoid::nanoid!(), bot_id, home, question, now_iso8601()],
        )?;
        Ok(db.query_row(
            &format!(
                "{SELECT} WHERE h.home_chat_id = ? AND h.bot_id = ? AND h.question = ?
                 AND h.status = 'pending'"
            ),
            [home, bot_id, question],
            row_to_proposal,
        )?)
    }

    pub fn handoffs(&self, home: &str) -> Result<Vec<HandoffProposal>, DbError> {
        let mut stmt = self.connection().prepare(&format!(
            "{SELECT} WHERE h.home_chat_id = ? ORDER BY h.created_at, h.rowid"
        ))?;
        let mut rows = stmt
            .query_map([home], row_to_proposal)?
            .collect::<Result<Vec<_>, _>>()?;
        rows.extend(self.remote_handoffs(home)?);
        Ok(rows)
    }

    pub fn handoff(&self, id: &str) -> Result<Option<HandoffProposal>, DbError> {
        let here = self
            .connection()
            .query_row(&format!("{SELECT} WHERE h.id = ?"), [id], row_to_proposal)
            .optional()?;
        here.map_or_else(|| self.remote_handoff(id), |found| Ok(Some(found)))
    }

    /// Moves a pending proposal to `status`. A decided one keeps its status,
    /// except that an approval whose consult never started can be declined.
    pub fn decide_handoff(&self, id: &str, status: HandoffStatus) -> Result<(), DbError> {
        let status = match status {
            HandoffStatus::Approved => "approved",
            HandoffStatus::Declined => "declined",
            HandoffStatus::Pending => {
                return Err(DbError::Invalid("Choose approve or decline.".into()));
            }
        };
        self.connection().execute(
            &format!(
                "UPDATE project_handoff_proposals SET status = ?2, decided_at = ?3
                 WHERE id = ?1 AND (status = 'pending' OR (?2 = 'declined' AND {UNSTARTED}))"
            ),
            params![id, status, now_iso8601()],
        )?;
        Ok(())
    }
}
