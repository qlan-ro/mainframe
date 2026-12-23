use axum::Router;
use axum::extract::{Path, State};
use axum::routing::get;

use super::{adding, project};
use crate::templates::{self, BotTemplate, PublishTemplate, ReplaceTemplate};
use crate::{ApiResult, Body, Caller, CloudStore};

pub(super) fn routes() -> Router<CloudStore> {
    Router::new()
        .route("/bot-templates", get(list).post(publish))
        .route("/bot-templates/{template}", get(get_one).patch(replace))
}

async fn list(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
) -> ApiResult<Vec<BotTemplate>> {
    project(store, caller, id, templates::list).await
}

async fn get_one(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, template)): Path<(String, String)>,
) -> ApiResult<BotTemplate> {
    project(store, caller, id, move |tx, access| {
        templates::get(tx, access, &template)
    })
    .await
}

async fn publish(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(input): Body<PublishTemplate>,
) -> ApiResult<BotTemplate> {
    adding(store, caller, id, move |tx, access| {
        templates::publish(tx, access, input)
    })
    .await
}

async fn replace(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, template)): Path<(String, String)>,
    Body(input): Body<ReplaceTemplate>,
) -> ApiResult<BotTemplate> {
    adding(store, caller, id, move |tx, access| {
        templates::replace(tx, access, &template, input)
    })
    .await
}
