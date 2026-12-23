use crate::{ApiResult, Body, Caller, CloudStore, handoffs, relay::keys};
use axum::{
    Router,
    extract::{Path, State},
    routing::{get, post},
};
use mainframe_branch_channel::{Grant, Kind};
use serde::{Deserialize, Serialize};

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/members/{membership_id}/keys", get(directory))
        .route("/shares/{share_id}/relay", post(view))
        .route("/handoffs/{offer}/relay", post(receive))
        .route("/handoffs/{offer}/source", get(source_status).post(source))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Device {
    pub(super) public_key: String,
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
        let accepted = handoffs::bind(tx, a, &offer, &input.public_key)?;
        relay.presence.seen(&offer);
        if !accepted {
            return Ok(Vec::new());
        }
        relay.pending(tx, a, Kind::Handoff, &offer, owner)
    })
    .await
}

#[derive(Serialize)]
struct SourceStatus {
    online: bool,
}

async fn source_status(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, offer)): Path<(String, String)>,
) -> ApiResult<SourceStatus> {
    let relay = store.relay.clone();
    super::project(store, caller, id, move |tx, a| {
        let offer = handoffs::get(tx, a, &offer)?;
        Ok(SourceStatus {
            online: relay.presence.is_online(&offer.id),
        })
    })
    .await
}
