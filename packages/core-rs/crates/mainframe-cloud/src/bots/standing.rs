//! Lets a bot's worker ask whether a member whose work it runs still has access. Their tickets
//! end within minutes, while a run or a schedule they started can go on for days.

use rusqlite::{OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

use crate::{ApiError, secret};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Question {
    project_id: String,
    worker_id: String,
    bot_id: String,
    receipt: String,
}

#[derive(Serialize)]
pub(crate) struct Standing {
    active: bool,
    /// Said only about an active member, who can still read the bot's conversations.
    removed: bool,
}

pub(super) fn owns_project(tx: &Transaction<'_>, member: &str) -> Result<bool, ApiError> {
    let role = "SELECT role = 'owner' FROM memberships WHERE id = ?1";
    Ok(tx.query_row(role, [member], |row| row.get(0))?)
}

/// What the worker shows to ask about this member later. It opens nothing and never changes, so
/// that nobody can replace the one a worker holds.
pub(super) fn receipt(tx: &Transaction<'_>, bot: &str, member: &str) -> Result<String, ApiError> {
    let held = tx
        .query_row(
            "SELECT receipt FROM shared_bot_receipts WHERE bot_id = ?1 AND membership_id = ?2",
            [bot, member],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(receipt) = held {
        return Ok(receipt);
    }
    let receipt = secret::generate();
    tx.execute(
        "INSERT INTO shared_bot_receipts (bot_id, membership_id, receipt) VALUES (?1, ?2, ?3)",
        [bot, member, &receipt],
    )?;
    Ok(receipt)
}

/// An unknown receipt reads like an ended access, so the answer says nothing about anyone else.
pub(crate) fn check(tx: &Transaction<'_>, asked: &Question) -> Result<Standing, ApiError> {
    let removed = tx
        .query_row(
            "SELECT b.removed_at IS NOT NULL FROM shared_bot_receipts r
         JOIN shared_bots b ON b.id = r.bot_id
         JOIN shared_bot_viewers v ON v.bot_id = r.bot_id AND v.membership_id = r.membership_id
         WHERE r.receipt = ?1 AND b.id = ?2 AND b.project_id = ?3 AND b.worker_id = ?4",
            [
                &asked.receipt,
                &asked.bot_id,
                &asked.project_id,
                &asked.worker_id,
            ],
            |row| row.get(0),
        )
        .optional()?;
    Ok(Standing {
        active: removed.is_some(),
        removed: removed.unwrap_or(false),
    })
}
