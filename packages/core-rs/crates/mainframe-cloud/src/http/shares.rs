use axum::extract::{Path, State};

use crate::access::require_member;
use crate::error::{ApiResult, Body, Data};
use crate::identity::Caller;
use crate::shares::{self, NewShare, Share, ShareDetail, SharePatch};
use crate::store::CloudStore;

pub(super) async fn list(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<Share>> {
    store
        .transact(move |tx| shares::list(tx, &require_member(tx, &member, &id)?))
        .await
        .map(Data)
}

pub(super) async fn create(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path(id): Path<String>,
    Body(input): Body<NewShare>,
) -> ApiResult<Share> {
    store
        .transact(move |tx| shares::create(tx, &require_member(tx, &member, &id)?, input))
        .await
        .map(Data)
}

pub(super) async fn get(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, share_id)): Path<(String, String)>,
) -> ApiResult<ShareDetail> {
    store
        .transact(move |tx| shares::detail(tx, &require_member(tx, &member, &id)?, &share_id))
        .await
        .map(Data)
}

pub(super) async fn update(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, share_id)): Path<(String, String)>,
    Body(input): Body<SharePatch>,
) -> ApiResult<Share> {
    store
        .transact(move |tx| {
            shares::update(tx, &require_member(tx, &member, &id)?, &share_id, input)
        })
        .await
        .map(Data)
}

pub(super) async fn revoke(
    State(store): State<CloudStore>,
    Caller(member): Caller,
    Path((id, share_id)): Path<(String, String)>,
) -> ApiResult<()> {
    store
        .transact(move |tx| shares::revoke(tx, &require_member(tx, &member, &id)?, &share_id, None))
        .await
        .map(Data)
}
