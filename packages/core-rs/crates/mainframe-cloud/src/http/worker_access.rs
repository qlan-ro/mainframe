use axum::extract::{DefaultBodyLimit, Path, State, rejection::JsonRejection};
use axum::routing::post;
use axum::{Json, Router};
use serde::{Deserialize, Serialize};

use super::project;
use crate::workers::streams::StreamCheck;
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
        .route("/v1/worker-access/stream", post(check_stream))
        .layer(DefaultBodyLimit::max(2048))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    /// The ticket this one replaces.
    renews: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Release {
    ticket: String,
    /// Another ticket took its place, so the connections it opened stay.
    #[serde(default)]
    renewed: bool,
}

#[derive(Serialize)]
struct Status {
    active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    stream: Option<String>,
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
    input: Result<Json<Request>, JsonRejection>,
) -> ApiResult<Issued> {
    let Json(input) = input.map_err(invalid_body)?;
    let tickets = store.tickets.clone();
    project(store, caller, id, move |tx, access| {
        tickets.issue(tx, access, &worker, input.renews.as_deref())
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
        tickets.release(access, &worker, &input.ticket, input.renewed)
    })
    .await
}

async fn check(
    State(store): State<CloudStore>,
    input: Result<Json<Check>, JsonRejection>,
) -> ApiResult<Status> {
    let Json(input) = input.map_err(invalid_body)?;
    let stream = store.tickets.check(&store, input).await?;
    Ok(Data(Status {
        active: stream.is_some(),
        stream,
    }))
}

/// Asked about a connection that is already open. It never admits a new one.
async fn check_stream(
    State(store): State<CloudStore>,
    input: Result<Json<StreamCheck>, JsonRejection>,
) -> ApiResult<Status> {
    let Json(input) = input.map_err(invalid_body)?;
    let active = store.tickets.check_stream(&store, input).await?;
    Ok(Data(Status {
        active,
        stream: None,
    }))
}
