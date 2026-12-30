mod held;
mod read;
mod requests;
mod revoke;
pub(crate) mod streams;
pub(crate) mod tickets;

pub(crate) use revoke::end_membership;

use rusqlite::{Transaction, params};
use serde::Deserialize;

use crate::access::{Access, is_live_membership};
use crate::error::ApiError;
use crate::store::new_id;
use crate::validate::{NAME_MAX, client_id, required_text};
pub(crate) use read::{Worker, get, list, require_grant};
use requests::{Change, reused};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Registration {
    request_id: String,
    name: String,
    public_id: String,
    #[serde(default)]
    project_wide: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Edit {
    revision: i64,
    request_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Grant {
    revision: i64,
    request_id: String,
    granted: bool,
}

fn validate(input: &Registration) -> Result<String, ApiError> {
    let name = required_text("name", &input.name, NAME_MAX)?;
    client_id("publicId", &input.public_id)?;
    if input.public_id.contains(['.', ':'])
        || name.contains(['/', '\\'])
        || name.chars().any(char::is_control)
    {
        return Err(ApiError::bad_request(
            "invalid_request",
            "Use a display name and a public worker ID.",
        ));
    }
    Ok(name)
}

pub(crate) fn register(
    tx: &Transaction<'_>,
    access: &Access,
    input: Registration,
) -> Result<Worker, ApiError> {
    if !access.is_owner() {
        return Err(ApiError::owner_required());
    }
    let name = validate(&input)?;
    let change = Change {
        request_id: &input.request_id,
        revision: 0,
        grant: None,
    };
    if let Some(id) = change.previous(tx, access)? {
        let worker = get(tx, access, &id)?;
        if worker.name != name
            || worker.public_id != input.public_id
            || worker.project_wide != input.project_wide
        {
            return Err(reused());
        }
        return Ok(worker);
    }
    let id = insert_worker(tx, access, &input, &name)?;
    if input.project_wide {
        for member in live_memberships(tx, &access.project.id)? {
            grant(tx, &id, &member)?;
        }
    } else {
        grant(tx, &id, access.membership_id())?;
    }
    change.record(tx, access, &id)?;
    get(tx, access, &id)
}

fn insert_worker(
    tx: &Transaction<'_>,
    access: &Access,
    input: &Registration,
    name: &str,
) -> Result<String, ApiError> {
    let active: usize = tx.query_row(
        "SELECT count(*) FROM project_workers WHERE project_id=?1 AND retired_at IS NULL",
        [&access.project.id],
        |r| r.get(0),
    )?;
    if active >= 32 {
        return Err(ApiError::new(
            axum::http::StatusCode::TOO_MANY_REQUESTS,
            "worker_limit",
            "This project already has 32 workers. Retire a worker before adding another.",
        ));
    }
    let id = new_id();
    let inserted = tx.execute(
        "INSERT INTO project_workers (id, project_id, name, public_id, project_wide)
         VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT(project_id, public_id) DO NOTHING",
        params![
            id,
            access.project.id,
            name,
            input.public_id,
            input.project_wide
        ],
    )?;
    if inserted == 0 {
        return Err(ApiError::conflict(
            "worker_exists",
            "This worker ID is already registered.",
        ));
    }
    Ok(id)
}

/// Gives a new membership a fresh workspace on every active project-wide worker.
pub(crate) fn join(tx: &Transaction<'_>, project: &str, member: &str) -> Result<(), ApiError> {
    let ids = column(
        tx,
        "SELECT id FROM project_workers
         WHERE project_id = ?1 AND project_wide = 1 AND retired_at IS NULL",
        project,
    )?;
    for id in ids {
        grant(tx, &id, member)?;
        tx.execute(
            "UPDATE project_workers SET revision = revision + 1 WHERE id = ?1",
            [&id],
        )?;
    }
    Ok(())
}

fn live_memberships(tx: &Transaction<'_>, project: &str) -> Result<Vec<String>, ApiError> {
    column(
        tx,
        "SELECT id FROM memberships WHERE project_id = ?1 AND ended_at IS NULL",
        project,
    )
}

fn column(tx: &Transaction<'_>, sql: &str, arg: &str) -> Result<Vec<String>, ApiError> {
    let mut stmt = tx.prepare(sql)?;
    let rows = stmt.query_map([arg], |row| row.get(0))?;
    Ok(rows.collect::<Result<_, _>>()?)
}

fn grant(tx: &Transaction<'_>, worker: &str, member: &str) -> Result<(), ApiError> {
    tx.execute(
        "INSERT INTO worker_grants (worker_id, membership_id, workspace_id, granted)
         VALUES (?1, ?2, ?3, 1)
         ON CONFLICT(worker_id, membership_id) DO UPDATE SET granted = 1",
        params![worker, member, new_id()],
    )?;
    Ok(())
}

pub(crate) fn set_grant(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    member: &str,
    input: Grant,
) -> Result<Worker, ApiError> {
    let change = Change {
        request_id: &input.request_id,
        revision: input.revision,
        grant: Some((member, input.granted)),
    };
    edit(tx, access, id, change, || {
        if !is_live_membership(tx, &access.project.id, member)? {
            return Err(ApiError::not_found(
                "member_not_found",
                "This member is not in the project.",
            ));
        }
        if input.granted {
            grant(tx, id, member)?;
        } else {
            revoke::revoke(tx, id, member)?;
        }
        Ok(())
    })
}

pub(crate) fn retire(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    input: Edit,
) -> Result<Worker, ApiError> {
    let change = Change {
        request_id: &input.request_id,
        revision: input.revision,
        grant: None,
    };
    edit(tx, access, id, change, || revoke::retire(tx, id))
}

fn edit(
    tx: &Transaction<'_>,
    access: &Access,
    id: &str,
    change: Change<'_>,
    apply: impl FnOnce() -> Result<(), ApiError>,
) -> Result<Worker, ApiError> {
    if !access.is_owner() {
        return Err(ApiError::owner_required());
    }
    if change.revision < 1 {
        return Err(ApiError::bad_request(
            "invalid_request",
            "Use the worker's current revision.",
        ));
    }
    let worker = get(tx, access, id)?;
    if let Some(previous) = change.previous(tx, access)? {
        if previous != id {
            return Err(reused());
        }
        return Ok(worker);
    }
    if worker.retired_at.is_some() {
        return Err(ApiError::conflict(
            "worker_retired",
            "This worker has retired.",
        ));
    }
    if worker.revision != change.revision {
        return Err(ApiError::conflict(
            "stale_revision",
            "Worker access changed. Refresh and try again.",
        ));
    }
    apply()?;
    tx.execute(
        "UPDATE project_workers SET revision = revision + 1 WHERE id = ?1",
        [id],
    )?;
    change.record(tx, access, id)?;
    get(tx, access, id)
}
