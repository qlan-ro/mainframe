use crate::{ApiError, ApiResult, Body, Caller, CloudStore, relay::keys};
use axum::{
    Router,
    extract::{Path, State},
    routing::{get, post},
};
use mainframe_branch_channel::{Grant, Kind};
use serde::Deserialize;

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/members/{membership_id}/keys", get(directory))
        .route("/shares/{share_id}/relay", post(view))
        .route("/handoffs/{offer}/relay", post(receive))
        .route("/handoffs/{offer}/source", post(source))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Device {
    public_key: String,
}

async fn directory(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, member)): Path<(String, String)>,
) -> ApiResult<Vec<String>> {
    super::project(store, caller, id, move |tx, a| keys::list(tx, a, &member)).await
}

async fn view(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, share)): Path<(String, String)>,
    Body(input): Body<Device>,
) -> ApiResult<Grant> {
    let relay = store.relay.clone();
    super::project(store, caller, id, move |tx, a| {
        relay.offer(tx, a, &share, Kind::Share, &input.public_key)
    })
    .await
}

async fn receive(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, offer)): Path<(String, String)>,
    Body(input): Body<Device>,
) -> ApiResult<Grant> {
    let relay = store.relay.clone();
    super::project(store, caller, id, move |tx, a| {
        relay.offer(tx, a, &offer, Kind::Handoff, &input.public_key)
    })
    .await
}

async fn source(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, offer)): Path<(String, String)>,
    Body(input): Body<Device>,
) -> ApiResult<Vec<Grant>> {
    let relay = store.relay.clone();
    super::project(store, caller, id, move |tx, a| {
        let owner = keys::register(tx, a, &input.public_key)?;
        let updated = tx.execute(
            "UPDATE handoff_offers SET public_key=?1 WHERE id=?2 AND project_id=?3
            AND owner_id=?4 AND status='accepted' AND (public_key IS NULL OR public_key=?1)",
            rusqlite::params![input.public_key, offer, a.project.id, a.membership_id()],
        )?;
        if updated != 1 {
            return Err(ApiError::not_found(
                "handoff_not_found",
                "This hand-off is unavailable.",
            ));
        }
        relay.pending(tx, a, Kind::Handoff, &offer, owner)
    })
    .await
}
