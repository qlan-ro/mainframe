//! `POST /api/task-sessions/import`: the task links a client kept on its own
//! device before the daemon stored them. Repeating it changes nothing.

use std::collections::HashMap;
use std::sync::Arc;

use axum::Router;
use axum::extract::State;
use axum::http::StatusCode;
use axum::response::Response;
use axum::routing::post;
use mainframe_types::task_key::is_task_key;
use serde::Deserialize;

use crate::ctx::AppCtx;
use crate::respond::{ApiError, ok};
use crate::routes::body::RequestJson;

const MAX_LINKS: usize = 500;

#[derive(Deserialize)]
struct Import {
    links: Vec<Link>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Link {
    task_key: String,
    chat_id: String,
}

async fn import(
    State(ctx): State<Arc<AppCtx>>,
    body: RequestJson<Import>,
) -> Result<Response, ApiError> {
    let links = body.0?.links;
    if links.len() > MAX_LINKS || !links.iter().all(|link| is_task_key(&link.task_key)) {
        return Err(ApiError::new(
            StatusCode::BAD_REQUEST,
            "Send at most 500 links, each with a task and a chat.",
        ));
    }
    let mut keys = HashMap::new();
    for link in links {
        // The first one stands, as in the store.
        keys.entry(link.chat_id).or_insert(link.task_key);
    }
    let stored: Vec<_> = keys.clone().into_iter().collect();
    let linked = ctx
        .core
        .db
        .call(move |db| db.chats.import_task_keys(&stored))
        .await?;
    for id in &linked {
        ctx.chat.chat_manager.show_task_key(id, &keys[id]);
    }
    Ok(ok(serde_json::json!({ "imported": linked.len() })))
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new().route("/api/task-sessions/import", post(import))
}

#[cfg(test)]
#[path = "task_sessions_tests.rs"]
mod tests;
