use axum::Router;
use axum::extract::{Path, State};
use axum::routing::{get, post, put};

use super::{adding, project};
use crate::workers::{self, Edit, Grant, Registration, Worker};
use crate::{ApiResult, Body, Caller, CloudStore};

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .merge(super::worker_access::routes())
        .route("/workers", get(list).post(register))
        .route("/workers/{worker}", get(detail))
        .route("/workers/{worker}/grants/{member}", put(set_grant))
        .route("/workers/{worker}/retire", post(retire))
}

async fn list(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<Worker>> {
    project(store, caller, id, workers::list).await
}

async fn detail(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, worker)): Path<(String, String)>,
) -> ApiResult<Worker> {
    project(store, caller, id, move |tx, access| {
        workers::get(tx, access, &worker)
    })
    .await
}

async fn register(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(input): Body<Registration>,
) -> ApiResult<Worker> {
    adding(store, caller, id, move |tx, access| {
        workers::register(tx, access, input)
    })
    .await
}

async fn set_grant(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, worker, member)): Path<(String, String, String)>,
    Body(input): Body<Grant>,
) -> ApiResult<Worker> {
    project(store, caller, id, move |tx, access| {
        workers::set_grant(tx, access, &worker, &member, input)
    })
    .await
}

async fn retire(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, worker)): Path<(String, String)>,
    Body(input): Body<Edit>,
) -> ApiResult<Worker> {
    project(store, caller, id, move |tx, access| {
        workers::retire(tx, access, &worker, input)
    })
    .await
}
