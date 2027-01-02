//! `/api/credentials`: metadata, grants and the signed decisions behind them.
//! No answer carries a value. Contract: `docs/projects/CREDENTIALS.md`.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::extract::{ConnectInfo, Path, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::middleware::{Next, from_fn, from_fn_with_state};
use axum::response::{IntoResponse as _, Response};
use axum::routing::{delete, get, post, put};
use axum::{Extension, Router};
use mainframe_automations::credentials::SecretValue;
use mainframe_runtime::auth::TokenPayload;
use mainframe_runtime::auth::local_credentials::verify_local_credential_token;
use mainframe_types::credential::CredentialPurpose;
use serde::Deserialize;

use crate::credentials::{
    Approval, Change, CredentialFailure, CredentialService, SentValue, check_native,
    is_private_transport,
};
use crate::ctx::AppCtx;
use crate::local_app::is_app;
use crate::middleware::private;
use crate::respond::{fail, ok, ok_empty};
use crate::routes::body::RequestJson;
use crate::routes::delegated_tasks::run_to_completion;

type Answer = Result<Response, CredentialFailure>;

pub(super) fn service(ctx: &AppCtx) -> Result<Arc<CredentialService>, CredentialFailure> {
    let service = ctx.services.credentials.clone();
    service.ok_or(CredentialFailure::NotRunning)
}

/// The parsed body. serde's own message could quote a value, so a body that
/// does not parse is only called invalid.
pub(super) fn body<T>(parsed: RequestJson<T>) -> Result<T, CredentialFailure> {
    parsed.0.map_err(|_| CredentialFailure::InvalidBody)
}

pub(super) fn check_transport(
    peer: SocketAddr,
    headers: &HeaderMap,
) -> Result<(), CredentialFailure> {
    if is_private_transport(peer, headers) {
        Ok(())
    } else {
        Err(CredentialFailure::InsecureTransport)
    }
}

async fn list(State(ctx): State<Arc<AppCtx>>) -> Answer {
    Ok(ok(service(&ctx)?.list().await?))
}

async fn status(State(ctx): State<Arc<AppCtx>>) -> Answer {
    Ok(ok(service(&ctx)?.status().await?))
}

/// The chat's agent tries again with a value the person just replaced. The
/// daemon writes the message, so a caller names only a credential it lists.
async fn retry(State(ctx): State<Arc<AppCtx>>, Path((id, chat)): Path<(String, String)>) -> Answer {
    let listed = service(&ctx)?.list().await?;
    let found = listed
        .into_iter()
        .find(|one| one.id == id && one.purpose == CredentialPurpose::Agent)
        .ok_or(CredentialFailure::NotFound)?;
    let sent = run_to_completion(async move {
        let chats = &ctx.chat.chat_manager;
        chats.retry_replaced_key(&chat, &found.name).await
    })
    .await;
    Ok(match sent {
        Ok(Ok(())) => ok_empty(),
        Ok(Err(error)) => fail(StatusCode::CONFLICT, error.to_string()),
        Err(error) => fail(StatusCode::INTERNAL_SERVER_ERROR, error.to_string()),
    })
}

#[derive(Deserialize)]
struct Accept {
    accepted: bool,
}

async fn accept_plaintext(State(ctx): State<Arc<AppCtx>>, parsed: RequestJson<Accept>) -> Answer {
    let accepted = body(parsed)?.accepted;
    let service = service(&ctx)?;
    service.accept_plaintext(accepted).await?;
    Ok(ok(service.status().await?))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Key {
    public_key: String,
}

/// A key swapped on the way here would sign for whoever swapped it, so it
/// travels under the same rule as a value.
async fn register_key(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    device: Option<Extension<TokenPayload>>,
    headers: HeaderMap,
    parsed: RequestJson<Key>,
) -> Answer {
    check_native(&headers)?;
    check_transport(peer, &headers)?;
    let verify = verify_local_credential_token;
    if !is_app(&ctx, &headers, device.is_some(), verify) {
        return Err(CredentialFailure::AppTokenRequired);
    }
    let key = body(parsed)?.public_key;
    let service = service(&ctx)?;
    service.register_key(&key).await?;
    Ok(ok(service.status().await?))
}

async fn requests(State(ctx): State<Arc<AppCtx>>) -> Answer {
    Ok(ok(service(&ctx)?.requests()))
}

async fn request(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Answer {
    Ok(ok(service(&ctx)?.request(&id)?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Ask {
    change: Change,
    #[serde(default)]
    value: Option<SecretValue>,
}

async fn ask(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    device: Option<Extension<TokenPayload>>,
    headers: HeaderMap,
    parsed: RequestJson<Ask>,
) -> Answer {
    let Ask { change, value } = body(parsed)?;
    if change.adds_voice_key() && !ctx.core.personal_worker {
        return Err(CredentialFailure::VoiceNotOffered);
    }
    let sent = match value {
        Some(value) => {
            check_transport(peer, &headers)?;
            let Extension(device) = device.ok_or(CredentialFailure::DeviceTokenRequired)?;
            let device_id = device.device_id;
            Some(SentValue { value, device_id })
        }
        None => None,
    };
    Ok(ok(service(&ctx)?.ask(change, sent).await?))
}

async fn approve(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Path(id): Path<String>,
    parsed: RequestJson<Approval>,
) -> Answer {
    check_native(&headers)?;
    let approval = body(parsed)?;
    if approval.value.is_some() {
        check_transport(peer, &headers)?;
    }
    Ok(ok(service(&ctx)?.approve(&id, approval).await?))
}

async fn decline(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Answer {
    service(&ctx)?.decline(&id)?;
    Ok(ok_empty())
}

async fn remove(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Answer {
    if service(&ctx)?.delete(&id).await? == CredentialPurpose::Voice {
        ctx.services.voice.end_sessions().await;
    }
    Ok(ok_empty())
}

async fn grants(State(ctx): State<Arc<AppCtx>>, Path(id): Path<String>) -> Answer {
    Ok(ok(service(&ctx)?.grants(&id).await?))
}

async fn remove_grant(
    State(ctx): State<Arc<AppCtx>>,
    Path((id, grant)): Path<(String, String)>,
) -> Answer {
    service(&ctx)?.remove_grant(&id, &grant).await?;
    Ok(ok_empty())
}

/// Unlike `middleware/source.rs`, this refuses the address the request was sent to.
pub(super) async fn app_origins_only(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    if ctx.core.sent_by_own_page(peer, request.headers()) {
        next.run(request).await
    } else {
        CredentialFailure::OriginNotAllowed.into_response()
    }
}

pub fn router(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/credentials", get(list))
        .route("/api/credentials/status", get(status))
        .route("/api/credentials/plaintext", put(accept_plaintext))
        .route("/api/credentials/key", post(register_key))
        .route("/api/credentials/requests", get(requests).post(ask))
        .route(
            "/api/credentials/requests/{id}",
            get(request).delete(decline),
        )
        .route("/api/credentials/requests/{id}/approve", post(approve))
        .route("/api/credentials/{id}", delete(remove))
        .route("/api/credentials/{id}/retry/{chat}", post(retry))
        .route("/api/credentials/{id}/grants", get(grants))
        .route("/api/credentials/{id}/grants/{grant}", delete(remove_grant))
        .layer(from_fn_with_state(Arc::clone(ctx), app_origins_only))
        .layer(from_fn(private))
}

#[cfg(test)]
#[path = "credentials_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "credentials_access_tests.rs"]
mod access_tests;

#[cfg(test)]
#[path = "credentials_waiting_tests.rs"]
mod waiting_tests;

#[cfg(test)]
#[path = "credentials_removed_bot_tests.rs"]
mod removed_bot_tests;

#[cfg(test)]
#[path = "credentials_call_tests.rs"]
mod call_tests;
