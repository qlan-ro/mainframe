//! Automations v2 CRUD + runs routes (contract §4): WS4 envelope, 202 on a
//! started manual run.

use std::sync::Arc;

use axum::Json;
use axum::Router;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, patch, post};
use mainframe_automations::domain::{AutomationCreateInput, SchedulePattern};
use mainframe_automations::ports::to_run_summary;
use mainframe_automations::{AutomationsEngine, EngineError};
use serde::Deserialize;
use serde_json::json;

use crate::ctx::AppCtx;
use crate::respond::{fail, ok, ok_empty};
use crate::routes::body::{RequestJson, parse_body};

mod errors;
mod news;
mod timeline;
pub(crate) use errors::engine_error;

/// Every handler self-gates on the engine (503 when it is absent).
pub(crate) fn engine(ctx: &AppCtx) -> Option<&Arc<AutomationsEngine>> {
    ctx.services.automations.as_ref()
}

pub(crate) fn unavailable() -> Response {
    fail(
        StatusCode::SERVICE_UNAVAILABLE,
        "automation service not available",
    )
}

async fn list(
    State(ctx): State<Arc<AppCtx>>,
    Query(params): Query<std::collections::HashMap<String, String>>,
) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match engine.list().await {
        Ok(list) => {
            // `?projectId=` scopes the list to that project PLUS unscoped
            // automations (project_id null — legacy/global ones, which every
            // project may run). No param returns everything.
            let filtered = match params
                .get("projectId")
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
            {
                Some(pid) => list
                    .into_iter()
                    .filter(|a| a.project_id.as_deref().is_none_or(|p| p == pid))
                    .collect(),
                None => list,
            };
            ok(filtered)
        }
        Err(err) => engine_error(err),
    }
}

async fn create(State(ctx): State<Arc<AppCtx>>, body: Bytes) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    let Some(input): Option<AutomationCreateInput> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "invalid automation body");
    };
    match engine.create(input).await {
        Ok(summary) => ok(summary),
        Err(err) => engine_error(err),
    }
}

async fn get_one(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match registration::get_with_registrations(engine, &id, ctx.core.port).await {
        Ok(Some(summary)) => ok(summary),
        Ok(None) => fail(StatusCode::NOT_FOUND, "automation not found"),
        Err(err) => engine_error(err),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AutomationUpdateInput {
    expected_updated_at: i64,
    #[serde(flatten)]
    input: AutomationCreateInput,
}

async fn update(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>, body: Bytes) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    let Some(edit): Option<AutomationUpdateInput> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "invalid automation body");
    };
    match engine
        .update(&id, edit.expected_updated_at, edit.input)
        .await
    {
        Ok(summary) => ok(summary),
        Err(err) => engine_error(err),
    }
}

/// Deletes the automation, its runs and the sessions they started.
pub(crate) async fn delete_with_chats(
    ctx: &AppCtx,
    engine: &AutomationsEngine,
    id: &str,
) -> Result<(), EngineError> {
    let cleanup = async |runs: Vec<String>| {
        if runs.is_empty() {
            return Ok(());
        }
        let chats = ctx
            .core
            .db
            .call(move |db| db.chats.automation_chat_ids(&runs))
            .await
            .map_err(|error| {
                tracing::warn!(%error, "could not list automation chats");
                EngineError::ChatCleanup
            })?;
        for chat in chats {
            crate::acp_ws::delete_run_chat(ctx, &chat)
                .await
                .map_err(|_| EngineError::ChatCleanup)?;
        }
        Ok(())
    };
    engine.delete(id, cleanup).await
}

async fn remove(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match delete_with_chats(&ctx, engine, &id).await {
        Ok(()) => ok_empty(),
        Err(err) => engine_error(err),
    }
}

#[derive(Deserialize)]
struct EnabledBody {
    enabled: bool,
}

/// The library toggle's route.
async fn set_enabled(
    State(ctx): State<Arc<AppCtx>>,
    Path(id): Path<String>,
    body: Bytes,
) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    let Some(parsed): Option<EnabledBody> = parse_body(&body) else {
        return fail(StatusCode::BAD_REQUEST, "body must be { enabled: boolean }");
    };
    match engine.set_enabled(&id, parsed.enabled).await {
        Ok(summary) => ok(summary),
        Err(err) => engine_error(err),
    }
}

/// 202 — the run started; progress streams over `automation.run.updated`.
async fn run_manually(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match engine.run_manually(&id).await {
        Ok(run) => (
            StatusCode::ACCEPTED,
            Json(json!({ "success": true, "data": to_run_summary(&run) })),
        )
            .into_response(),
        Err(err) => engine_error(err),
    }
}

async fn list_runs(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match engine.list_runs(&id).await {
        Ok(runs) => ok(runs),
        Err(err) => engine_error(err),
    }
}

async fn get_run(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match engine.get_run(&id).await {
        Ok(Some(run)) => ok(json!({
            "run": to_run_summary(&run),
            "timeline": timeline::project_timeline(&run),
        })),
        Ok(None) => fail(StatusCode::NOT_FOUND, "run not found"),
        Err(err) => engine_error(err),
    }
}

async fn cancel_run(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match engine.cancel_run(&id).await {
        Ok(()) => ok_empty(),
        Err(err) => engine_error(err),
    }
}

/// The next two runs of a schedule nobody has saved yet.
async fn preview(
    State(ctx): State<Arc<AppCtx>>,
    RequestJson(pattern): RequestJson<SchedulePattern>,
) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    let pattern = match pattern {
        Ok(pattern) => pattern,
        Err(err) => return fail(StatusCode::BAD_REQUEST, err.to_string()),
    };
    match engine.preview_schedule(&pattern) {
        Ok(runs) => ok(json!({ "nextRuns": runs })),
        Err(err) => engine_error(err),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .merge(super::assistant_automations::router())
        .route("/api/automations", get(list).post(create))
        .route("/api/automation-schedule/preview", post(preview))
        .route("/api/automation-news", get(news::list))
        .route("/api/automations/{id}/news-seen", post(news::mark_seen))
        .route(
            "/api/automations/{id}",
            get(get_one).put(update).delete(remove),
        )
        .route("/api/automations/{id}/enabled", patch(set_enabled))
        .route(
            "/api/automations/{id}/webhooks/{triggerId}/register",
            post(registration::register),
        )
        .route(
            "/api/automations/{id}/runs",
            post(run_manually).get(list_runs),
        )
        .route("/api/automation-runs/{id}", get(get_run))
        .route(
            "/api/automation-runs/{id}/output",
            get(timeline::step_output),
        )
        .route("/api/automation-runs/{id}/cancel", post(cancel_run))
}

mod registration;

#[cfg(test)]
mod automations_tests;
#[cfg(test)]
mod webhook_tests;
