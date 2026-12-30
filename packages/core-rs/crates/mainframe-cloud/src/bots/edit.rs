//! What the project owner changes on a shared bot. The worker reads it with its next ticket check.
use std::collections::HashSet;

use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};

use super::tickets::BotTickets;
use super::{SELECT, SharedBot, not_found, read, validate_name};
use crate::access::Access;
use crate::error::ApiError;
use crate::store::now;
use crate::templates::optional_model;
use crate::validate::{TEXT_MAX, bounded_text};

#[derive(Serialize)]
pub(crate) struct Settings {
    #[serde(flatten)]
    bot: SharedBot,
    instructions: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct BotEdit {
    revision: i64,
    name: String,
    purpose: Option<String>,
    instructions: String,
    model: Option<String>,
    audience: String,
    #[serde(default)]
    membership_ids: Vec<String>,
}

fn owned(tx: &Transaction<'_>, access: &Access, id: &str) -> Result<SharedBot, ApiError> {
    if !access.is_owner() {
        return Err(ApiError::owner_required());
    }
    tx.query_row(
        &format!("{SELECT} WHERE b.project_id = ?1 AND b.id = ?2"),
        [access.project.id.as_str(), id],
        |row| read(tx, row),
    )
    .optional()?
    .ok_or_else(not_found)
}

pub(crate) fn settings(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
) -> Result<Settings, ApiError> {
    let bot = owned(tx, access, id)?;
    let sql = "SELECT instructions FROM shared_bots WHERE id = ?1";
    let instructions = tx.query_row(sql, [id], |row| row.get(0))?;
    Ok(Settings { bot, instructions })
}

fn require_current(bot: &SharedBot, revision: i64) -> Result<(), ApiError> {
    if bot.revision != revision {
        return Err(ApiError::conflict(
            "stale_revision",
            "This shared bot changed. Reload it and try again.",
        ));
    }
    Ok(())
}

fn check_members(
    tx: &Transaction<'_>,
    access: &Access,
    bot: &SharedBot,
    edit: &BotEdit,
) -> Result<(), ApiError> {
    let members = &edit.membership_ids;
    let valid = match edit.audience.as_str() {
        "project" => members.is_empty(),
        "selected" => !members.is_empty(),
        _ => false,
    };
    if !valid {
        return Err(ApiError::bad_request(
            "invalid_audience",
            "Choose everyone with access to the worker or select at least one member.",
        ));
    }
    let mut stmt = tx.prepare_cached(
        "SELECT 1 FROM live_worker_grants WHERE worker_id = ?1 AND membership_id = ?2",
    )?;
    let mut seen = HashSet::new();
    for member in members {
        if member == access.membership_id()
            || !seen.insert(member)
            || !stmt.exists([&bot.worker_id, member])?
        {
            return Err(ApiError::bad_request(
                "invalid_recipient",
                "Select each teammate once and check that they can use this bot’s worker.",
            ));
        }
    }
    Ok(())
}

fn same_audience(bot: &SharedBot, edit: &BotEdit) -> bool {
    let current: HashSet<_> = bot.membership_ids.iter().flatten().collect();
    bot.audience == edit.audience && current == edit.membership_ids.iter().collect()
}

/// Also drops teammates who lost the worker since, so a later grant doesn't bring them back.
fn save_members(tx: &Transaction<'_>, id: &str, edit: &BotEdit) -> Result<(), ApiError> {
    tx.execute("DELETE FROM shared_bot_members WHERE bot_id = ?1", [id])?;
    for member in &edit.membership_ids {
        tx.execute(
            "INSERT OR IGNORE INTO shared_bot_members (bot_id, membership_id) VALUES (?1, ?2)",
            [id, member],
        )?;
    }
    Ok(())
}

fn change_audience(
    tx: &Transaction<'_>,
    tickets: &BotTickets,
    id: &str,
    edit: &BotEdit,
) -> Result<(), ApiError> {
    save_members(tx, id, edit)?;
    tx.execute(
        "UPDATE shared_bots SET audience = ?2, audience_changes = audience_changes + 1
         WHERE id = ?1",
        [id, &edit.audience],
    )?;
    end_outsiders(tx, tickets, id)
}

/// Ends the tickets of everyone the bot's audience no longer includes.
fn end_outsiders(tx: &Transaction<'_>, tickets: &BotTickets, id: &str) -> Result<(), ApiError> {
    let mut stmt = tx.prepare("SELECT membership_id FROM shared_bot_viewers WHERE bot_id = ?1")?;
    let viewers = stmt.query_map([id], |row| row.get(0))?;
    tickets.keep_only(id, &viewers.collect::<Result<Vec<_>, _>>()?)
}

/// The owner always belongs to a selected audience, so a transfer changes it.
pub(crate) fn follow_owner(
    tx: &Transaction<'_>,
    tickets: &BotTickets,
    project: &str,
) -> Result<(), ApiError> {
    let mut stmt = tx.prepare(
        "UPDATE shared_bots SET audience_changes = audience_changes + 1
         WHERE project_id = ?1 AND audience = 'selected' RETURNING id",
    )?;
    let bots = stmt.query_map([project], |row| row.get(0))?;
    for bot in bots.collect::<Result<Vec<String>, _>>()? {
        end_outsiders(tx, tickets, &bot)?;
    }
    Ok(())
}

/// Replaces every editable field at once. Nothing is saved when `revision` is stale.
pub(crate) fn edit(
    tx: &Transaction<'_>,
    access: &Access,
    tickets: &BotTickets,
    id: &str,
    edit: BotEdit,
) -> Result<Settings, ApiError> {
    let bot = owned(tx, access, id)?;
    if bot.removed_at.is_some() {
        return Err(ApiError::conflict(
            "bot_removed",
            "This shared bot was removed.",
        ));
    }
    require_current(&bot, edit.revision)?;
    let name = validate_name(&edit.name)?;
    let purpose = super::validate_purpose(edit.purpose.as_deref().unwrap_or(&bot.purpose))?;
    let instructions = bounded_text("instructions", &edit.instructions, TEXT_MAX)?;
    let model = optional_model(edit.model.clone())?;
    if same_audience(&bot, &edit) {
        save_members(tx, id, &edit)?;
    } else {
        check_members(tx, access, &bot, &edit)?;
        change_audience(tx, tickets, id, &edit)?;
    }
    tx.execute(
        "UPDATE shared_bots SET name = ?2, instructions = ?3, model = ?4, purpose = ?5, revision = revision + 1
         WHERE id = ?1",
        params![id, name, instructions, model, purpose],
    )?;
    settings(tx, access, id)
}

/// The audience can still read its conversations. A repeated removal returns the same bot.
pub(crate) fn remove(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    revision: i64,
) -> Result<SharedBot, ApiError> {
    let bot = owned(tx, access, id)?;
    if bot.removed_at.is_some() {
        return Ok(bot);
    }
    require_current(&bot, revision)?;
    tx.execute(
        "UPDATE shared_bots SET removed_at = ?2, revision = revision + 1 WHERE id = ?1",
        params![id, now()],
    )?;
    owned(tx, access, id)
}
