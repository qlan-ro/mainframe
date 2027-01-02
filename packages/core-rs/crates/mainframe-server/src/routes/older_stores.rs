//! `GET /api/older-stores`: files of older versions that hold newer tasks or automations.

use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::response::Response;
use axum::routing::get;
use serde_json::{Value, json};

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};

async fn older_stores(State(ctx): State<Arc<AppCtx>>) -> Result<Response, ApiError> {
    let found = ctx.core.db.call(|db| db.older_stores_changed()).await;
    let found = found.map_err(|error| ApiError::internal("reading the older stores", error))?;
    let found = found.iter();
    let found: Vec<Value> = found
        .map(|store| json!({ "holds": store.holds, "path": store.path }))
        .collect();
    Ok(ok(found))
}

pub(crate) fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/older-stores", get(older_stores))
}
