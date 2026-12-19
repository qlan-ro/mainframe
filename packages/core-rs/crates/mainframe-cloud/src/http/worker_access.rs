use axum::extract::{DefaultBodyLimit, Path, State, rejection::JsonRejection};
use axum::routing::post;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use super::project;
use crate::workers::tickets::{Check, Issued};
use crate::{ApiError, ApiResult, Caller, CloudStore, Data};

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/workers/{worker}/access", post(issue))
        .route("/workers/{worker}/access/release", post(release))
        .layer(DefaultBodyLimit::max(2048))
}

pub(super) fn callback() -> Router<CloudStore> {
    Router::new()
        .route("/v1/worker-access/check", post(check))
        .layer(DefaultBodyLimit::max(2048))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Release {
    ticket: String,
}

#[derive(Serialize)]
struct Status {
    active: bool,
}

fn invalid_body(error: JsonRejection) -> ApiError {
    ApiError::new(
        error.status(),
        "invalid_body",
        "Invalid worker access request.",
    )
}

async fn issue(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, worker)): Path<(String, String)>,
    input: Result<Json<Map<String, Value>>, JsonRejection>,
) -> ApiResult<Issued> {
    if !input.map_err(invalid_body)?.is_empty() {
        return Err(ApiError::new(
            axum::http::StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_body",
            "Send an empty object.",
        ));
    }
    let tickets = store.tickets.clone();
    project(store, caller, id, move |tx, access| {
        tickets.issue(tx, access, &worker)
    })
    .await
}

async fn release(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, worker)): Path<(String, String)>,
    input: Result<Json<Release>, JsonRejection>,
) -> ApiResult<()> {
    let Json(input) = input.map_err(invalid_body)?;
    let tickets = store.tickets.clone();
    project(store, caller, id, move |_, access| {
        tickets.release(access, &worker, &input.ticket)
    })
    .await
}

async fn check(
    State(store): State<CloudStore>,
    input: Result<Json<Check>, JsonRejection>,
) -> ApiResult<Status> {
    let Json(input) = input.map_err(invalid_body)?;
    let active = store.tickets.check(&store, input).await?;
    Ok(Data(Status { active }))
}
