use mainframe_types::chat::{Chat, ProcessState};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::segment::SegmentResultDelta;
use mainframe_types::stopped::StoppedBy;
use rusqlite::{Connection, OptionalExtension, params};

use super::{ChatsRepository, update_columns};
use crate::{DbError, chat_segments_repo};

#[derive(Clone)]
pub struct PendingClaudeInit {
    pub session_id: String,
    pub segment_id: String,
    pub native_ref: String,
}

#[derive(Clone)]
pub struct TurnResult {
    pub pending_init: Option<PendingClaudeInit>,
    pub reported_cost: Option<f64>,
    pub tokens_input: i64,
    pub tokens_output: i64,
    pub first_message_id: Option<String>,
    pub last_message_id: Option<String>,
    pub context_tokens: Option<i64>,
    pub process_state: ProcessState,
    pub failed_at: Option<String>,
    pub failure_reason: Option<String>,
    pub stopped_by: Option<StoppedBy>,
    pub last_answer: Option<String>,
    /// Whether the person has something new to see. An interrupted run is their own doing.
    pub unread: bool,
    pub updated_at: String,
}

pub struct ResultTotals {
    pub charge: f64,
    pub total_cost: f64,
    pub total_tokens_input: i64,
    pub total_tokens_output: i64,
}

impl TurnResult {
    pub fn claude_charge(&self, previous: Option<f64>) -> f64 {
        let total = self.reported_cost.unwrap_or_default();
        match previous {
            Some(old) if old <= total => total - old,
            _ => total,
        }
    }

    pub fn segment_delta(&self, charge: f64) -> SegmentResultDelta {
        SegmentResultDelta {
            cost: charge,
            tokens_input: self.tokens_input,
            tokens_output: self.tokens_output,
            first_message_id: self.first_message_id.clone(),
            last_message_id: self.last_message_id.clone(),
        }
    }

    pub fn totals(&self, chat: &Chat, charge: f64) -> ResultTotals {
        self.add_to(
            charge,
            chat.total_cost,
            chat.total_tokens_input,
            chat.total_tokens_output,
        )
    }

    fn add_to(&self, charge: f64, cost: f64, input: i64, output: i64) -> ResultTotals {
        ResultTotals {
            charge,
            total_cost: cost + charge,
            total_tokens_input: input.saturating_add(self.tokens_input),
            total_tokens_output: output.saturating_add(self.tokens_output),
        }
    }

    pub fn patch(&self, totals: &ResultTotals) -> ChatPatch {
        ChatPatch {
            total_cost: Some(totals.total_cost),
            total_tokens_input: Some(totals.total_tokens_input),
            total_tokens_output: Some(totals.total_tokens_output),
            last_context_tokens_input: self.context_tokens,
            process_state: Some(Some(self.process_state)),
            failed_at: Some(self.failed_at.clone()),
            failure_reason: Some(self.failure_reason.clone()),
            stopped_by: Some(self.stopped_by.clone()),
            last_answer: Some(self.last_answer.clone()),
            outcome: Some(None),
            unread_at: self.unread.then(|| Some(self.updated_at.clone())),
            updated_at: Some(self.updated_at.clone()),
            ..Default::default()
        }
    }
}

impl ChatsRepository {
    pub fn record_claude_result(
        &self,
        chat_id: &str,
        session_id: &str,
        turn: &TurnResult,
    ) -> Result<ResultTotals, DbError> {
        if session_id.trim().is_empty() {
            return Err(DbError::Invariant("empty Claude session id".into()));
        }
        if turn
            .reported_cost
            .is_some_and(|cost| !cost.is_finite() || cost < 0.0)
        {
            return Err(DbError::Invariant("invalid Claude session cost".into()));
        }
        let tx = self.db.unchecked_transaction()?;
        if let Some(init) = &turn.pending_init {
            if init.session_id != session_id {
                return Err(DbError::Invariant("stale Claude init".into()));
            }
            crate::chat_native_sessions::recover_claude_init(&tx, chat_id, init)?;
        }
        let totals = active_totals(&tx, chat_id, session_id, turn)?;
        if let Some(total) = turn.reported_cost {
            save_cost(&tx, chat_id, session_id, total)?;
        }
        if update_columns(&tx, chat_id, &turn.patch(&totals))? != 1
            || chat_segments_repo::add_result(&tx, chat_id, &turn.segment_delta(totals.charge))?
                != 1
        {
            return Err(DbError::Invariant("incomplete Claude result update".into()));
        }
        tx.commit()?;
        Ok(totals)
    }
}

fn active_totals(
    db: &Connection,
    chat_id: &str,
    session_id: &str,
    turn: &TurnResult,
) -> Result<ResultTotals, DbError> {
    db.query_row(
        "SELECT c.total_cost, c.total_tokens_input, c.total_tokens_output, cost.total_usd
         FROM chats c
         JOIN chat_segments s ON s.chat_id = c.id AND s.closed_at IS NULL
         JOIN chat_native_sessions n ON n.id = s.native_session_ref AND n.chat_id = c.id
         LEFT JOIN claude_session_costs cost ON cost.chat_id = c.id AND cost.session_id = ?2
         WHERE c.id = ?1 AND n.adapter_id = 'claude' AND n.borrowed_from_chat_id IS NULL
           AND c.adapter_id = 'claude' AND c.claude_session_id = ?2 AND n.native_session_id = ?2",
        [chat_id, session_id],
        |row| {
            let charge = turn.claude_charge(row.get(3)?);
            Ok(turn.add_to(charge, row.get(0)?, row.get(1)?, row.get(2)?))
        },
    )
    .optional()?
    .ok_or_else(|| DbError::Invariant("Claude result does not match active session".into()))
}

fn save_cost(db: &Connection, chat_id: &str, session_id: &str, total: f64) -> Result<(), DbError> {
    let changed = db.execute(
        "INSERT INTO claude_session_costs (chat_id, session_id, total_usd) VALUES (?, ?, ?)
         ON CONFLICT(chat_id, session_id) DO UPDATE SET total_usd = excluded.total_usd",
        params![chat_id, session_id, total],
    )?;
    if changed != 1 {
        return Err(DbError::Invariant("missing Claude cost update".into()));
    }
    Ok(())
}
