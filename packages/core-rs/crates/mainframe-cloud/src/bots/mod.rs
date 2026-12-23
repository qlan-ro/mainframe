pub(crate) mod edit;
pub(crate) mod tickets;

use rusqlite::{OptionalExtension, Row, Transaction, params};
use serde::{Deserialize, Serialize};

use crate::access::Access;
use crate::error::ApiError;
use crate::store::{new_id, now};
use crate::templates;
use crate::validate::{NAME_MAX, client_id, required_text};
use crate::workers::require_grant;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SharedBot {
    id: String,
    project_id: String,
    pub(crate) worker_id: String,
    worker_name: String,
    audience_revision: i64,
    template_id: String,
    template_revision: i64,
    name: String,
    adapter_id: Option<String>,
    model: Option<String>,
    created_by: String,
    created_at: String,
    revision: i64,
    removed_at: Option<String>,
    audience: String,
    /// Who reads its conversations besides the owner. Everyone in the audience sees this.
    #[serde(skip_serializing_if = "Option::is_none")]
    membership_ids: Option<Vec<String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NewBot {
    worker_id: String,
    template_id: String,
    template_revision: i64,
    name: String,
    request_id: String,
}

const SELECT: &str = "SELECT b.id, b.project_id, b.worker_id, b.template_id, b.template_revision,
    b.name, b.adapter_id, b.model, b.created_by, b.created_at, w.name,
    w.revision + b.audience_changes, b.revision, b.removed_at, b.audience FROM shared_bots b
    JOIN project_workers w ON w.id = b.worker_id";

/// Only bots whose audience includes the caller, on a worker they hold a live grant for.
const VISIBLE: &str = "JOIN shared_bot_viewers v ON v.bot_id = b.id AND v.membership_id = ?2
    WHERE b.project_id = ?1";

fn read(tx: &Transaction<'_>, row: &Row<'_>) -> rusqlite::Result<SharedBot> {
    let id: String = row.get(0)?;
    let audience: String = row.get(14)?;
    let membership_ids = (audience == "selected")
        .then(|| {
            let mut stmt = tx.prepare_cached(
                "SELECT s.membership_id FROM shared_bot_members s
                 JOIN shared_bot_viewers v USING (bot_id, membership_id)
                 JOIN memberships m ON m.id = s.membership_id AND m.role != 'owner'
                 WHERE s.bot_id = ?1 ORDER BY s.rowid",
            )?;
            stmt.query_map([&id], |r| r.get(0))?.collect()
        })
        .transpose()?;
    Ok(SharedBot {
        id,
        project_id: row.get(1)?,
        worker_id: row.get(2)?,
        template_id: row.get(3)?,
        template_revision: row.get(4)?,
        name: row.get(5)?,
        adapter_id: row.get(6)?,
        model: row.get(7)?,
        created_by: row.get(8)?,
        created_at: row.get(9)?,
        worker_name: row.get(10)?,
        audience_revision: row.get(11)?,
        revision: row.get(12)?,
        removed_at: row.get(13)?,
        audience,
        membership_ids,
    })
}

fn not_found() -> ApiError {
    ApiError::not_found("bot_not_found", "This shared bot is unavailable.")
}

/// The bots in use, or the removed ones, whose conversations stay readable.
pub(crate) fn list(
    tx: &Transaction<'_>,
    access: &Access,
    removed: bool,
) -> Result<Vec<SharedBot>, ApiError> {
    let mut stmt = tx.prepare(&format!(
        "{SELECT} {VISIBLE} AND (b.removed_at IS NOT NULL) = ?3 ORDER BY b.name COLLATE NOCASE, b.id"
    ))?;
    let rows = stmt.query_map(
        params![access.project.id, access.membership_id(), removed],
        |row| read(tx, row),
    )?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub(crate) fn get(tx: &Transaction<'_>, access: &Access, id: &str) -> Result<SharedBot, ApiError> {
    tx.query_row(
        &format!("{SELECT} {VISIBLE} AND b.id = ?3"),
        params![access.project.id, access.membership_id(), id],
        |row| read(tx, row),
    )
    .optional()?
    .ok_or_else(not_found)
}

fn validate_name(name: &str) -> Result<String, ApiError> {
    let name = required_text("name", name, NAME_MAX)?;
    if name.contains(['/', '\\']) || name.chars().any(char::is_control) {
        return Err(ApiError::bad_request(
            "invalid_request",
            "Use a display name for the shared bot.",
        ));
    }
    Ok(name)
}

fn previous(
    tx: &Transaction<'_>,
    access: &Access,
    input: &NewBot,
    name: &str,
) -> Result<Option<SharedBot>, ApiError> {
    let found = tx
        .query_row(
            &format!("{SELECT} WHERE b.created_by = ?1 AND b.request_id = ?2"),
            params![access.membership_id(), input.request_id],
            |row| read(tx, row),
        )
        .optional()?;
    let Some(bot) = found else { return Ok(None) };
    let same = bot.worker_id == input.worker_id
        && bot.template_id == input.template_id
        && bot.template_revision == input.template_revision
        && (bot.revision > 1 || bot.name == name);
    if !same {
        return Err(ApiError::conflict(
            "request_id_reused",
            "This requestId belongs to a different shared bot.",
        ));
    }
    get(tx, access, &bot.id).map(Some)
}

/// Snapshots the reviewed template revision into a new bot on a project worker.
pub(crate) fn create(
    tx: &Transaction<'_>,
    access: &Access,
    input: NewBot,
) -> Result<SharedBot, ApiError> {
    if !access.is_owner() {
        return Err(ApiError::owner_required());
    }
    client_id("requestId", &input.request_id)?;
    let name = validate_name(&input.name)?;
    if let Some(bot) = previous(tx, access, &input, &name)? {
        return Ok(bot);
    }
    require_grant(tx, access, &input.worker_id)?;
    let template = templates::get(tx, access, &input.template_id)?;
    if template.revision != input.template_revision {
        return Err(ApiError::conflict(
            "stale_revision",
            "This template changed. Review it again before creating the bot.",
        ));
    }
    let skills = serde_json::to_string(&template.skills).map_err(|_| ApiError::internal())?;
    let id = new_id();
    tx.execute(
        "INSERT INTO shared_bots (id, project_id, worker_id, sandbox_id, template_id,
           template_revision, name, instructions, skills, adapter_id, model, created_by,
           request_id, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        params![
            id,
            access.project.id,
            input.worker_id,
            new_id(),
            template.id,
            template.revision,
            name,
            template.instructions,
            skills,
            template.adapter_id,
            template.model,
            access.membership_id(),
            input.request_id,
            now()
        ],
    )?;
    get(tx, access, &id)
}
