//! What automations did while the person was away.

use std::sync::Arc;

use axum::extract::{Path, State};
use axum::response::Response;
use serde_json::json;

use super::{engine, engine_error, unavailable};
use crate::ctx::AppCtx;
use crate::respond::{ok, ok_empty};

/// What ran, or should have, since yesterday, and which agents may be asking something.
pub(super) async fn list(State(ctx): State<Arc<AppCtx>>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    let found = async { Ok((engine.news().await?, engine.waiting_agents().await?)) };
    match found.await {
        Ok((news, waiting)) => ok(json!({ "news": news, "waiting": waiting })),
        Err(err) => engine_error(err),
    }
}

pub(super) async fn mark_seen(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let Some(engine) = engine(&ctx) else {
        return unavailable();
    };
    match engine.mark_news_seen(&id).await {
        Ok(()) => ok_empty(),
        Err(err) => engine_error(err),
    }
}
