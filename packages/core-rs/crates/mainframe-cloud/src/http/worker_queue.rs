use axum::{
    Router,
    extract::{DefaultBodyLimit, State},
    routing::post,
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};

use crate::workers::tickets::last_revocation;
use crate::{ApiError, ApiResult, Body, CloudStore, Data};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Workspace {
    project_id: String,
    worker_id: String,
    workspace_id: String,
}

#[derive(Serialize)]
struct Admission {
    active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    epoch: Option<i64>,
}

fn epoch(tx: &Transaction<'_>, workspace: &Workspace) -> Result<Option<i64>, ApiError> {
    let member = tx
        .query_row(
            "SELECT membership_id FROM live_worker_grants
         WHERE project_id=?1 AND worker_id=?2 AND workspace_id=?3",
            params![
                workspace.project_id,
                workspace.worker_id,
                workspace.workspace_id
            ],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    member
        .map(|id| last_revocation(tx, &workspace.worker_id, &id))
        .transpose()
}

async fn check(
    State(store): State<CloudStore>,
    Body(workspace): Body<Workspace>,
) -> ApiResult<Admission> {
    let epoch = store.transact(move |tx| epoch(tx, &workspace)).await?;
    Ok(Data(Admission {
        active: epoch.is_some(),
        epoch,
    }))
}

/// Serve only on the private worker network, never on the desktop API listener.
pub fn queue_router(store: CloudStore) -> Router {
    Router::new()
        .route("/v1/worker-access/queue", post(check))
        .layer(DefaultBodyLimit::max(2048))
        .with_state(store)
}
