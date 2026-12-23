use axum::extract::{Path, State};
use rusqlite::{Transaction, params};
use serde::{Deserialize, Serialize};

use super::project;
use crate::access::Access;
use crate::{ApiError, ApiResult, Body, Caller, CloudStore};

/// What the owner decides for the whole project. Cloud stores it and enforces nothing.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Settings {
    shared_bot_voice: bool,
    revision: i64,
}

fn current(tx: &Transaction<'_>, access: &Access) -> Result<Settings, ApiError> {
    Ok(tx.query_row(
        "SELECT shared_bot_voice, settings_revision FROM projects WHERE id = ?1",
        [&access.project.id],
        |row| {
            Ok(Settings {
                shared_bot_voice: row.get(0)?,
                revision: row.get(1)?,
            })
        },
    )?)
}

pub(super) async fn read(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Settings> {
    project(store, caller, id, current).await
}

pub(super) async fn replace(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(input): Body<Settings>,
) -> ApiResult<Settings> {
    project(store, caller, id, move |tx, access| {
        if !access.is_owner() {
            return Err(ApiError::owner_required());
        }
        let changed = tx.execute(
            "UPDATE projects SET shared_bot_voice = ?2, settings_revision = settings_revision + 1
             WHERE id = ?1 AND settings_revision = ?3",
            params![access.project.id, input.shared_bot_voice, input.revision],
        )?;
        if changed == 0 {
            return Err(ApiError::conflict(
                "stale_revision",
                "The project settings changed. Reload them and try again.",
            ));
        }
        current(tx, access)
    })
    .await
}
