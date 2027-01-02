//! `/api/env-keys`: the keys agents wait for, and the person's answer. A value
//! only ever comes in: no answer, error or log line has one.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use axum::extract::{ConnectInfo, Path, Query, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{from_fn, from_fn_with_state};
use axum::response::{IntoResponse as _, Response};
use axum::routing::{get, post};
use mainframe_automations::credentials::SecretValue;
use mainframe_services::workspace::env_file::EnvFileError;
use mainframe_types::stopped::env_key_continuation;
use mainframe_types::time::now_ms;
use serde::Deserialize;

use super::credentials::{app_origins_only, body, check_transport, service};
use crate::credentials::{CredentialService, EnvKeyFailure, EnvKeyRequest};
use crate::ctx::AppCtx;
use crate::middleware::private;
use crate::respond::{fail, fail_code, ok, ok_empty};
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
async fn go_on(ctx: &AppCtx, request: &EnvKeyRequest, filled: bool) -> Response {
    let text = env_key_continuation(&request.name, filled, now_ms());
    let chats = &ctx.chat.chat_manager;
    let Err(error) = chats.send_agent_message(&request.chat_id, &text).await else {
        return ok_empty();
    };
    tracing::warn!(chat_id = request.chat_id, %error, "the agent was not told about the key it asked for");
    let left = if filled {
        "The key is saved in .env.local, but the agent didn’t go on. Tell it to continue.".into()
    } else {
        let name = &request.name;
        format!("The agent didn’t go on. Tell it to continue without {name}.")
    };
    fail_code(StatusCode::CONFLICT, "agent_not_told", left)
}

/// Runs to its end when the client leaves: a half-answered request would wait forever.
async fn answer(
    ctx: Arc<AppCtx>,
    service: Arc<CredentialService>,
    id: String,
    value: Option<SecretValue>,
) -> Response {
    let answered = run_to_completion(async move {
        let typed = value.as_ref().map(SecretValue::expose);
        let request = match service.answer_env_key(&id, typed).await {
            Ok(request) => request,
            Err(failure) => return refused(failure),
        };
        let told = go_on(&ctx, &request, value.is_some()).await;
        service.env_key_told(&request);
        told
    });
    answered.await.unwrap_or_else(|error| {
        tracing::error!(%error, "answering a key request failed");
        let failed = "Could not answer the request";
        fail(StatusCode::INTERNAL_SERVER_ERROR, failed)
    })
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
    match ready {
        Ok((service, value)) => answer(ctx, service, id, Some(value)).await,
        Err(error) => error.into_response(),
    }
}

async fn skip(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Response {
    match service(&ctx) {
        Ok(service) => answer(ctx, service, id, None).await,
        Err(error) => error.into_response(),
    }
}

pub fn router(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/env-keys", get(list))
        .route("/api/env-keys/{id}", post(fill).delete(skip))
        .layer(from_fn_with_state(Arc::clone(ctx), app_origins_only))
        .layer(from_fn(private))
}

#[cfg(test)]
#[path = "env_keys_tests.rs"]
mod tests;
