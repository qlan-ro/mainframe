use axum::{
    Router,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, header},
    routing::post,
};
use rusqlite::{OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};

use crate::workers::tickets::{Check, last_revocation};
use crate::{ApiError, ApiResult, Body, CloudStore, Data, secret};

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

fn admission(tx: &Transaction<'_>, workspace: &Workspace) -> Result<Admission, ApiError> {
    let epoch = epoch(tx, workspace)?;
    Ok(Admission {
        active: epoch.is_some(),
        epoch,
    })
}

async fn check(
    State(store): State<CloudStore>,
    Body(workspace): Body<Workspace>,
) -> ApiResult<Admission> {
    let answer = store.transact(move |tx| admission(tx, &workspace));
    answer.await.map(Data)
}

#[derive(Serialize)]
struct Credential {
    credential: String,
}

/// A workspace asks with its own credential, because queued work outlives a ticket.
async fn enroll(
    State(store): State<CloudStore>,
    Body(input): Body<Check>,
) -> ApiResult<Credential> {
    let workspace = input.workspace().to_owned();
    if store.tickets.check(&store, input).await?.is_none() {
        return Err(ApiError::unauthenticated());
    }
    let credential = secret::generate();
    let hash = secret::hash(&credential);
    store
        .transact(move |tx| {
            tx.execute(
                "INSERT INTO workspace_queues(workspace_id,credential_hash) VALUES (?1,?2)
                 ON CONFLICT(workspace_id) DO UPDATE SET credential_hash=excluded.credential_hash",
                params![workspace, hash],
            )?;
            Ok(())
        })
        .await?;
    Ok(Data(Credential { credential }))
}

async fn enrolled_check(
    State(store): State<CloudStore>,
    headers: HeaderMap,
    Body(workspace): Body<Workspace>,
) -> ApiResult<Admission> {
    let presented = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok()?.strip_prefix("Bearer "))
        .map(secret::hash)
        .ok_or_else(ApiError::unauthenticated)?;
    let answer = store.transact(move |tx| {
        let known: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM workspace_queues
             WHERE workspace_id=?1 AND credential_hash=?2)",
            params![workspace.workspace_id, presented],
            |row| row.get(0),
        )?;
        if !known {
            return Err(ApiError::unauthenticated());
        }
        admission(tx, &workspace)
    });
    answer.await.map(Data)
}

/// The authenticated counterpart of [`queue_router`], safe on the public listener.
pub(super) fn callback() -> Router<CloudStore> {
    Router::new()
        .route("/v1/workspace-queue", post(enrolled_check))
        .route("/v1/workspace-queue/credential", post(enroll))
        .layer(DefaultBodyLimit::max(2048))
}

/// Serve only on the private worker network, never on the desktop API listener.
pub fn queue_router(store: CloudStore) -> Router {
    Router::new()
        .route("/v1/worker-access/queue", post(check))
        .layer(DefaultBodyLimit::max(2048))
        .with_state(store)
}
