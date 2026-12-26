//! `/api/provider-setup`: what is installed on this computer, installing it
//! and signing in. A step needs the token only the app on this computer has,
//! so no agent, phone or other device can start one or see its sign-in page.

use std::net::SocketAddr;
use std::sync::Arc;

use axum::Router;
use axum::extract::{ConnectInfo, Path, Request, State};
use axum::http::StatusCode;
use axum::middleware::{Next, from_fn_with_state};
use axum::response::Response;
use axum::routing::{get, post};
use mainframe_runtime::auth::TokenPayload;
use mainframe_runtime::auth::local_provider_setup::verify_local_provider_setup_token;
use mainframe_types::provider_setup::{LocalProviderStatus, ProviderSetupStep, SetupProvider};

use crate::ctx::AppCtx;
use crate::local_app::is_app;
use crate::net::is_loopback_request;
use crate::provider_setup::SetupError;
use crate::respond::{fail, ok};

fn from_app(ctx: &AppCtx, peer: SocketAddr, request: &Request) -> bool {
    let headers = request.headers();
    let paired = request.extensions().get::<TokenPayload>().is_some();
    is_loopback_request(peer, headers)
        && is_app(ctx, headers, paired, verify_local_provider_setup_token)
}

async fn app_only(
    State(ctx): State<Arc<AppCtx>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    if from_app(&ctx, peer, &request) {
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
    if from_app(&ctx, peer, &request) {
        ok(setup.list_for_app().await)
    } else {
        ok(setup.list().await)
    }
}

fn started(result: Result<LocalProviderStatus, SetupError>) -> Response {
    result.map_or_else(
        |error| fail(StatusCode::CONFLICT, error.to_string()),
        ok::<LocalProviderStatus>,
    )
}

async fn install(State(ctx): State<Arc<AppCtx>>, Path(provider): Path<SetupProvider>) -> Response {
    let setup = &ctx.services.provider_setup;
    started(setup.start(provider, ProviderSetupStep::Install))
}

async fn sign_in(State(ctx): State<Arc<AppCtx>>, Path(provider): Path<SetupProvider>) -> Response {
    let setup = &ctx.services.provider_setup;
    started(setup.start(provider, ProviderSetupStep::SignIn))
}

async fn cancel(State(ctx): State<Arc<AppCtx>>, Path(provider): Path<SetupProvider>) -> Response {
    ok(ctx.services.provider_setup.cancel_sign_in(provider))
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
