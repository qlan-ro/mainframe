//! `automation_proposals` and `automation_reports` (migration 116): what an assistant proposed to
//! do with automations, and which runs were told to its chat. Accepting is the caller's to carry out.

use std::collections::HashSet;

use mainframe_types::automation::{
    AutomationProposal as Proposal, AutomationProposalAction as Action,
    AutomationProposalStatus as Status, AutomationQuietRun,
};
use mainframe_types::time::now_iso8601;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde_json::Value;

use crate::DbError;

const SELECT: &str = "SELECT id, action, automation_id, name, input, before, status, created_at, \
     base FROM automation_proposals";

/// The chat an automation `a` reports to: its assistant's, or the current coordinator's of the
/// same project once that assistant was replaced.
const TARGET: &str = "SELECT b.chat_id FROM project_bots owner JOIN project_bots b
       ON b.id = owner.id OR (owner.removed_at IS NOT NULL AND b.coordinator = 1
                              AND b.project_id = owner.project_id)
     JOIN chats c ON c.id = b.chat_id AND c.deleted_at IS NULL AND c.status <> 'archived'
     WHERE owner.id = a.reports_to AND b.removed_at IS NULL LIMIT 1";

/// What to record. `automation_id` is new for a create, so accepting it twice makes one automation.
pub struct NewProposal {
    pub chat_id: String,
    pub action: Action,
    pub automation_id: String,
    pub name: String,
    pub input: Option<Value>,
    pub before: Option<Value>,
    pub base: Option<i64>,
}

fn unreadable(
    column: usize,
    error: impl Into<Box<dyn std::error::Error + Send + Sync>>,
) -> rusqlite::Error {
    rusqlite::Error::FromSqlConversionFailure(column, rusqlite::types::Type::Text, error.into())
}

fn word<T>(row: &Row<'_>, column: usize, parse: fn(&str) -> Option<T>) -> rusqlite::Result<T> {
    let raw: String = row.get(column)?;
    parse(&raw)
        .ok_or_else(|| unreadable(column, format!("unknown automation proposal value {raw}")))
}

fn json(row: &Row<'_>, column: usize) -> rusqlite::Result<Option<Value>> {
    let raw: Option<String> = row.get(column)?;
    raw.map(|raw| serde_json::from_str(&raw).map_err(|error| unreadable(column, error)))
        .transpose()
}

fn read(row: &Row<'_>) -> rusqlite::Result<Proposal> {
    Ok(Proposal {
        id: row.get(0)?,
        action: word(row, 1, Action::parse)?,
        automation_id: row.get(2)?,
        name: row.get(3)?,
        input: json(row, 4)?,
        before: json(row, 5)?,
        status: word(row, 6, Status::parse)?,
        created_at: row.get(7)?,
        base: row.get(8)?,
    })
}

/// Records the proposal. It replaces the one that still waits in the chat for the same automation,
/// or for a new one with the same name.
pub fn propose(db: &Connection, new: &NewProposal) -> Result<Proposal, DbError> {
    let tx = db.unchecked_transaction()?;
    let now = now_iso8601();
    tx.execute(
        "UPDATE automation_proposals SET status = 'withdrawn', decided_at = ?4
         WHERE chat_id = ?1 AND status = 'pending' AND (automation_id = ?2
           OR (action = 'create' AND ?5 = 'create' AND lower(name) = lower(?3)))",
        params![
            new.chat_id,
            new.automation_id,
            new.name,
            now,
            new.action.as_str()
        ],
    )?;
    let id = nanoid::nanoid!();
    let text = |value: &Option<Value>| value.as_ref().map(Value::to_string);
    tx.execute(
        "INSERT INTO automation_proposals
             (id, chat_id, action, automation_id, name, input, before, base, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        params![
            id,
            new.chat_id,
            new.action.as_str(),
            new.automation_id,
            new.name,
            text(&new.input),
            text(&new.before),
            new.base,
            now
        ],
    )?;
    tx.commit()?;
    find(db, &new.chat_id, &id)?.ok_or_else(|| DbError::Invalid("The proposal is gone.".into()))
}

pub fn waiting(db: &Connection, chat_id: &str) -> Result<i64, DbError> {
    Ok(db.query_row(
        "SELECT COUNT(*) FROM automation_proposals WHERE chat_id = ? AND status = 'pending'",
        [chat_id],
        |row| row.get(0),
    )?)
}

/// The chat's proposals, oldest first.
pub fn list(db: &Connection, chat_id: &str) -> Result<Vec<Proposal>, DbError> {
    let mut stmt = db.prepare(&format!(
        "{SELECT} WHERE chat_id = ? ORDER BY created_at, rowid"
    ))?;
    Ok(stmt.query_map([chat_id], read)?.collect::<Result<_, _>>()?)
}

pub fn find(db: &Connection, chat_id: &str, id: &str) -> Result<Option<Proposal>, DbError> {
    Ok(db
        .query_row(
            &format!("{SELECT} WHERE chat_id = ? AND id = ?"),
            [chat_id, id],
            read,
        )
        .optional()?)
}

/// Settles the proposal while it still waits; returns whether it did.
pub fn decide(db: &Connection, chat_id: &str, id: &str, status: Status) -> Result<bool, DbError> {
    let changed = db.execute(
        "UPDATE automation_proposals SET status = ?3, decided_at = ?4
         WHERE chat_id = ?1 AND id = ?2 AND status = 'pending'",
        params![chat_id, id, status.as_str(), now_iso8601()],
    )?;
    Ok(changed == 1)
}

/// The assistant whose chat this is.
pub fn assistant_of(db: &Connection, chat_id: &str) -> Result<Option<String>, DbError> {
    Ok(db
        .query_row(
            "SELECT id FROM project_bots
             WHERE chat_id = ? AND coordinator = 1 AND removed_at IS NULL",
            [chat_id],
            |row| row.get(0),
        )
        .optional()?)
}

/// Where the automation's results go now.
pub fn report_chat(db: &Connection, automation_id: &str) -> Result<Option<String>, DbError> {
    Ok(db
        .query_row(
            &format!("SELECT ({TARGET}) FROM automations a WHERE a.id = ?"),
            [automation_id],
            |row| row.get(0),
        )
        .optional()?
        .flatten())
}

/// The automations whose results go to an assistant's chat.
pub fn reporting(db: &Connection) -> Result<HashSet<String>, DbError> {
    let mut stmt = db.prepare(&format!(
        "SELECT a.id FROM automations a WHERE a.reports_to IS NOT NULL AND ({TARGET}) IS NOT NULL"
    ))?;
    Ok(stmt
        .query_map([], |row| row.get(0))?
        .collect::<Result<_, _>>()?)
}

/// Records that a run was told to `chat_id`, or that nobody is there to tell.
pub fn record_report(
    db: &Connection,
    run: &AutomationQuietRun,
    chat_id: Option<&str>,
    nothing_new: bool,
) -> Result<(), DbError> {
    db.execute(
        "INSERT OR IGNORE INTO automation_reports (run_id, automation_id, name, chat_id, nothing_new, at)
         VALUES (?, ?, ?, ?, ?, ?)",
        params![run.run_id, run.automation_id, run.name, chat_id, nothing_new, run.at],
    )?;
    Ok(())
}

/// How many quiet runs a chat goes back.
const QUIET_RUNS: u32 = 200;

/// The latest runs that found nothing new, oldest first.
pub fn quiet_runs(db: &Connection, chat_id: &str) -> Result<Vec<AutomationQuietRun>, DbError> {
    let mut stmt = db.prepare(
        "SELECT run_id, automation_id, name, at FROM (
           SELECT *, rowid AS row FROM automation_reports
           WHERE chat_id = ? AND nothing_new = 1 ORDER BY at DESC, rowid DESC LIMIT ?
         ) ORDER BY at, row",
    )?;
    let rows = stmt.query_map(params![chat_id, QUIET_RUNS], |row| {
        Ok(AutomationQuietRun {
            run_id: row.get(0)?,
            automation_id: row.get(1)?,
            name: row.get(2)?,
            at: row.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<_, _>>()?)
}
