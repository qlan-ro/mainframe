use super::project;
use crate::validate::{NAME_MAX, required_text};
use crate::{ApiError, ApiResult, Body, Caller, CloudStore};
use axum::extract::{Path, State};
use serde::{Deserialize, Serialize};

#[derive(Serialize)]
pub(super) struct Coordinator {
    name: Option<String>,
    revision: i64,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Replacement {
    name: String,
    revision: i64,
}

pub(super) async fn read(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Coordinator> {
    project(store, caller, id, |_, access| {
        Ok(Coordinator {
            name: access.project.coordinator_name.clone(),
            revision: access.project.coordinator_revision,
        })
    })
    .await
}

pub(super) async fn replace(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(input): Body<Replacement>,
) -> ApiResult<Coordinator> {
    project(store, caller, id, move |tx, access| {
        if !access.is_owner() {
            return Err(ApiError::owner_required());
        }
        let name = required_text("name", &input.name, NAME_MAX)?;
        let changed = tx.execute(
            "UPDATE projects SET coordinator_name=?2, coordinator_revision=coordinator_revision+1
             WHERE id=?1 AND coordinator_revision=?3",
            rusqlite::params![access.project.id, name, input.revision],
        )?;
        if changed == 0 {
            return Err(ApiError::conflict(
                "stale_revision",
                "The coordinator changed. Reload the project and try again.",
            ));
        }
        Ok(Coordinator {
            name: Some(name),
            revision: input.revision + 1,
        })
    })
    .await
}
