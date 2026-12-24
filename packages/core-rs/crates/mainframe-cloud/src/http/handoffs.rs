use super::{adding, project, relay::Device};
use crate::handoffs::{self, Decision};
use crate::{ApiResult, Body, Caller, CloudStore, Data, HandoffOffer, NewHandoffOffer};
use axum::{
    Router,
    extract::{Path, State},
    routing::{get, post},
};
use rusqlite::Transaction;

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/handoffs", get(list).post(create))
        .route("/handoffs/{offer}", get(outcome))
        .route(
            "/handoffs/{offer}/accept",
            post(|state, caller, path| decide(state, caller, path, Decision::Accept)),
        )
        .route(
            "/handoffs/{offer}/decline",
            post(|state, caller, path| decide(state, caller, path, Decision::Decline)),
        )
        .route(
            "/handoffs/{offer}/withdraw",
            post(|state, caller, path| decide(state, caller, path, Decision::Withdraw)),
        )
        .route(
            "/handoffs/{offer}/supersede",
            post(|state, caller, path| decide(state, caller, path, Decision::Supersede)),
        )
        .route("/handoffs/{offer}/complete", post(complete))
}

async fn list(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<HandoffOffer>> {
    project(store, caller, id, handoffs::list).await
}

async fn create(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(input): Body<NewHandoffOffer>,
) -> ApiResult<HandoffOffer> {
    adding(store, caller, id, move |tx, access| {
        handoffs::create(tx, access, input)
    })
    .await
}

/// Checks access itself: the two people may read how it ended after they left the project.
async fn outcome(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, offer)): Path<(String, String)>,
) -> ApiResult<HandoffOffer> {
    let read = move |tx: &Transaction<'_>| handoffs::outcome(tx, &member, &id, &offer);
    store.transact(read).await.map(Data)
}

async fn complete(
    state: State<CloudStore>,
    caller: Caller,
    path: Path<(String, String)>,
    Body(Device { public_key: key }): Body<Device>,
) -> ApiResult<HandoffOffer> {
    decide(state, caller, path, Decision::Complete { key }).await
}

async fn decide(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, offer)): Path<(String, String)>,
    action: Decision,
) -> ApiResult<HandoffOffer> {
    project(store, caller, id, move |tx, access| {
        handoffs::decide(tx, access, &offer, action)
    })
    .await
}
