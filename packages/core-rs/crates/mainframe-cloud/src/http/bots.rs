use axum::extract::{
    DefaultBodyLimit, Path, Query, State,
    rejection::{JsonRejection, QueryRejection},
};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Map, Value};

use super::{adding, project};
use crate::bots::edit::{self, BotEdit, Settings};
use crate::bots::standing::{self, Question, Standing};
use crate::bots::tickets::{Check, Issued, Status};
use crate::bots::{self, NewBot, SharedBot};
use crate::{ApiError, ApiResult, Body, Caller, CloudStore, Data};

pub(super) fn routes() -> Router<CloudStore> {
    let access = Router::new()
        .route("/shared-bots/{bot}/access", post(issue))
        .route("/shared-bots/{bot}/access/release", post(release))
        .layer(DefaultBodyLimit::max(2048));
    Router::new()
        .merge(access)
        .route("/shared-bots", get(list).post(create))
        .route(
            "/shared-bots/{bot}",
            get(settings).put(replace).delete(remove),
        )
}

pub(super) fn callback() -> Router<CloudStore> {
    Router::new()
        .route("/v1/bot-access/check", post(check))
        .route("/v1/bot-access/standing", post(standing))
        .layer(DefaultBodyLimit::max(2048))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Release {
    ticket: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Listing {
    #[serde(default)]
    removed: bool,
}

/// The revision the owner looked at before removing the bot.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Reviewed {
    revision: i64,
}

fn parameters<T>(query: Result<Query<T>, QueryRejection>) -> Result<T, ApiError> {
    query
        .map(|Query(value)| value)
        .map_err(|error| ApiError::bad_request("invalid_request", error.body_text()))
}

fn invalid_body(error: JsonRejection) -> ApiError {
    ApiError::new(
        error.status(),
        "invalid_body",
        "Invalid shared bot access request.",
    )
}

async fn list(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    query: Result<Query<Listing>, QueryRejection>,
) -> ApiResult<Vec<SharedBot>> {
    let removed = parameters(query)?.removed;
    project(store, caller, id, move |tx, access| {
        bots::list(tx, access, removed)
    })
    .await
}

async fn settings(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, bot)): Path<(String, String)>,
) -> ApiResult<Settings> {
    project(store, caller, id, move |tx, access| {
        edit::settings(tx, access, &bot)
    })
    .await
}

async fn replace(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, bot)): Path<(String, String)>,
    Body(input): Body<BotEdit>,
) -> ApiResult<Settings> {
    let tickets = store.bot_tickets.clone();
    project(store, caller, id, move |tx, access| {
        edit::edit(tx, access, &tickets, &bot, input)
    })
    .await
}

async fn remove(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, bot)): Path<(String, String)>,
    query: Result<Query<Reviewed>, QueryRejection>,
) -> ApiResult<SharedBot> {
    let revision = parameters(query)?.revision;
    project(store, caller, id, move |tx, access| {
        edit::remove(tx, access, &bot, revision)
    })
    .await
}

async fn create(
    State(store): State<CloudStore>,
    caller: Caller,
    Path(id): Path<String>,
    Body(input): Body<NewBot>,
) -> ApiResult<SharedBot> {
    adding(store, caller, id, move |tx, access| {
        bots::create(tx, access, input)
    })
    .await
}

async fn issue(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, bot)): Path<(String, String)>,
    input: Result<Json<Map<String, Value>>, JsonRejection>,
) -> ApiResult<Issued> {
    if !input.map_err(invalid_body)?.is_empty() {
        return Err(ApiError::new(
            StatusCode::UNPROCESSABLE_ENTITY,
            "invalid_body",
            "Send an empty object.",
        ));
    }
    let tickets = store.bot_tickets.clone();
    project(store, caller, id, move |tx, access| {
        let worker = bots::get(tx, access, &bot)?.worker_id;
        tickets.issue(tx, access, &worker, &bot)
    })
    .await
}

async fn release(
    State(store): State<CloudStore>,
    caller: Caller,
    Path((id, bot)): Path<(String, String)>,
    input: Result<Json<Release>, JsonRejection>,
) -> ApiResult<()> {
    let Json(input) = input.map_err(invalid_body)?;
    let tickets = store.bot_tickets.clone();
    project(store, caller, id, move |_, access| {
        tickets.release(access, &bot, &input.ticket)
    })
    .await
}

async fn check(
    State(store): State<CloudStore>,
    input: Result<Json<Check>, JsonRejection>,
) -> ApiResult<Status> {
    let Json(input) = input.map_err(invalid_body)?;
    store
        .bot_tickets
        .clone()
        .check(&store, input)
        .await
        .map(Data)
}

async fn standing(
    State(store): State<CloudStore>,
    input: Result<Json<Question>, JsonRejection>,
) -> ApiResult<Standing> {
    let Json(input) = input.map_err(invalid_body)?;
    store
        .transact(move |tx| standing::check(tx, &input))
        .await
        .map(Data)
}
