//! `/api/provider-setup`: what is installed on this computer, installing it
//! and signing in. A step needs the token only the app on this computer has,
//! so no agent, phone or other device can start one or see its sign-in page.
//! A sign-in belongs to the client that started it, since a strict daemon takes
//! any paired device on this computer. For a device that is its pairing, so a
//! renewed token keeps it and pairing again does not.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use axum::extract::{ConnectInfo, Extension, Path, Request, State};
use axum::http::StatusCode;
use axum::middleware::{Next, from_fn_with_state};
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_runtime::auth::TokenPayload;
use mainframe_runtime::auth::local_provider_setup::verify_local_provider_setup_token;
use mainframe_types::provider_setup::{ProviderSetupStep, SetupProvider};

use crate::ctx::AppCtx;
use crate::local_app::is_app;
use crate::net::is_loopback_request;
use crate::provider_setup::{SetupClient, SetupError};
use crate::respond::{fail, ok};

/// The caller that may run a step: this computer's app, or on a strict daemon
/// a paired device that runs here.
fn setup_client(ctx: &AppCtx, peer: SocketAddr, request: &Request) -> Option<SetupClient> {
    let headers = request.headers();
    let device = request.extensions().get::<TokenPayload>();
    let allowed = is_loopback_request(peer, headers)
        && is_app(
            ctx,
            headers,
            device.is_some(),
            verify_local_provider_setup_token,
        );
    allowed.then(|| match device {
        Some(device) => SetupClient::Pairing {
            device_id: device.device_id.clone(),
            epoch: device.pairing_epoch(),
        },
        None => SetupClient::App,
    })
}

async fn app_only(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    mut request: Request,
    next: Next,
) -> Response {
    if let Some(client) = setup_client(&ctx, peer, &request) {
        request.extensions_mut().insert(client);
        return next.run(request).await;
    }
    tracing::warn!("provider setup rejected: not the app on this computer");
    fail(
        StatusCode::FORBIDDEN,
        "Only the Mainframe app on this computer can do this.",
    )
}

async fn list(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
) -> Response {
    let setup = &ctx.services.provider_setup;
    match setup_client(&ctx, peer, &request) {
        Some(client) => ok(setup.list_for(&client).await),
        None => ok(setup.list().await),
    }
}

fn answer<T: serde::Serialize>(result: Result<T, SetupError>) -> Response {
    result.map_or_else(
        |error| {
            let status = match error {
                SetupError::NotYours => StatusCode::FORBIDDEN,
                SetupError::Blocked(_) | SetupError::Busy(_) => StatusCode::CONFLICT,
            };
            fail(status, error.to_string())
        },
        ok,
    )
}

async fn install(
    State(ctx): State<Arc<AppCtx>>,
    Path(provider): Path<SetupProvider>,
    Extension(client): Extension<SetupClient>,
) -> Response {
    let setup = &ctx.services.provider_setup;
    answer(setup.start(provider, ProviderSetupStep::Install, client))
}

async fn sign_in(
    State(ctx): State<Arc<AppCtx>>,
    Path(provider): Path<SetupProvider>,
    Extension(client): Extension<SetupClient>,
) -> Response {
    let setup = &ctx.services.provider_setup;
    answer(setup.start(provider, ProviderSetupStep::SignIn, client))
}

async fn cancel(
    State(ctx): State<Arc<AppCtx>>,
    Path(provider): Path<SetupProvider>,
    Extension(client): Extension<SetupClient>,
) -> Response {
    let setup = &ctx.services.provider_setup;
    answer(setup.cancel_sign_in(provider, &client))
}

pub fn router(ctx: &Arc<AppCtx>) -> Router<Arc<AppCtx>> {
    Router::new()
        .route("/api/provider-setup/{provider}/install", post(install))
        .route(
            "/api/provider-setup/{provider}/sign-in",
            post(sign_in).delete(cancel),
        )
        .route_layer(from_fn_with_state(Arc::clone(ctx), app_only))
        .route("/api/provider-setup", get(list))
}

#[cfg(test)]
#[path = "provider_setup_tests.rs"]
mod tests;
