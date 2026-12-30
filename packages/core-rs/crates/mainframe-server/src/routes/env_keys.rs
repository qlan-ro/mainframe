//! `/api/env-keys`: the keys agents wait for, and the person's answer. A value
//! only ever comes in: no answer, error or log line has one.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use axum::extract::{ConnectInfo, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::from_fn;
use axum::response::{IntoResponse as _, Response};
use axum::routing::{get, post};
use mainframe_automations::credentials::SecretValue;
use mainframe_services::workspace::env_file::EnvFileError;
use mainframe_types::stopped::env_key_continuation;
use mainframe_types::time::now_ms;
use serde::Deserialize;

use super::credentials::{app_origins_only, body, check_transport, service};
use crate::credentials::{EnvKeyFailure, EnvKeyRequest};
use crate::ctx::AppCtx;
use crate::middleware::private;
use crate::respond::{fail_code, ok, ok_empty};
use crate::routes::body::RequestJson;
use crate::routes::delegated_tasks::run_to_completion;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct OfChat {
    chat_id: String,
}

#[derive(Deserialize)]
struct Fill {
    value: SecretValue,
}

fn refused(failure: EnvKeyFailure) -> Response {
    let (status, code) = match &failure {
        EnvKeyFailure::NotFound => (StatusCode::NOT_FOUND, "request_not_found"),
        EnvKeyFailure::File(EnvFileError::InvalidValue) => {
            (StatusCode::BAD_REQUEST, "invalid_env_value")
        }
        EnvKeyFailure::File(EnvFileError::Unwritable) => {
            (StatusCode::INTERNAL_SERVER_ERROR, "env_file_unwritable")
        }
        EnvKeyFailure::File(_) => (StatusCode::CONFLICT, "env_file_refused"),
        EnvKeyFailure::Store(_) => {
            let EnvKeyFailure::Store(error) = failure else {
                unreachable!()
            };
            return error.into_response();
        }
    };
    fail_code(status, code, failure)
}

async fn list(State(ctx): State<Arc<AppCtx>>, Query(of): Query<OfChat>) -> Response {
    match service(&ctx) {
        Ok(service) => ok(service.env_keys(&of.chat_id)),
        Err(error) => error.into_response(),
    }
}

/// Tells the agent that it can go on, never what the person typed. The request is
/// over either way, so a failure says what is left to do.
async fn go_on(ctx: Arc<AppCtx>, request: EnvKeyRequest, filled: bool) -> Response {
    let left = if filled {
        "The key is saved in .env.local, but the agent didn’t go on. Tell it to continue.".into()
    } else {
        let name = &request.name;
        format!("The agent didn’t go on. Tell it to continue without {name}.")
    };
    let sent = run_to_completion(async move {
        let text = env_key_continuation(&request.name, filled, now_ms());
        let chats = &ctx.chat.chat_manager;
        chats.send_agent_message(&request.chat_id, &text).await
    })
    .await;
    let error = match sent {
        Ok(Ok(())) => return ok_empty(),
        Ok(Err(error)) => error.to_string(),
        Err(error) => error.to_string(),
    };
    tracing::warn!(%error, "the agent was not told about the key it asked for");
    fail_code(StatusCode::CONFLICT, "agent_not_told", left)
}

async fn fill(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    Path(id): Path<String>,
    headers: HeaderMap,
    json: RequestJson<Fill>,
) -> Response {
    let ready = check_transport(peer, &headers)
        .and_then(|()| body(json))
        .and_then(|typed| Ok((service(&ctx)?, typed.value)));
    let (service, value) = match ready {
        Ok(ready) => ready,
        Err(error) => return error.into_response(),
    };
    match service.answer_env_key(&id, Some(value.expose())).await {
        Ok(request) => go_on(ctx, request, true).await,
        Err(failure) => refused(failure),
    }
}

async fn skip(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    let service = match service(&ctx) {
        Ok(service) => service,
        Err(error) => return error.into_response(),
    };
    match service.answer_env_key(&id, None).await {
        Ok(request) => go_on(ctx, request, false).await,
        Err(failure) => refused(failure),
    }
}

pub fn router() -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/env-keys", get(list))
        .route("/api/env-keys/{id}", post(fill).delete(skip))
        .layer(from_fn(app_origins_only))
        .layer(from_fn(private))
}

#[cfg(test)]
#[path = "env_keys_tests.rs"]
mod tests;
