use super::{adding, project};
use crate::handoffs::{self, Decision};
use crate::{ApiResult, Body, Caller, CloudStore, HandoffOffer, NewHandoffOffer};
use axum::{
    Router,
    extract::{Path, State},
    routing::{get, post},
};

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/handoffs", get(list).post(create))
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
            "/handoffs/{offer}/complete",
            post(|state, caller, path| decide(state, caller, path, Decision::Complete)),
        )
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
