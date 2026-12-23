#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(clippy::unwrap_used, reason = "Test fixtures and assertions")
)]
#[cfg(all(feature = "stub-sign-in", not(debug_assertions)))]
compile_error!("`stub-sign-in` lets anyone sign in as anyone. It never goes into a release build.");

mod github;
mod identity;
mod sign_in;
#[cfg(test)]
mod tests;

use axum::{
    Router,
    http::{HeaderValue, Method, header},
    middleware,
    routing::post,
};
use identity::Provider;
use mainframe_cloud::CloudStore;
use std::env;
use std::path::Path;
use tower_http::cors::CorsLayer;

fn app(store: CloudStore, provider: impl Provider, origins: Vec<HeaderValue>) -> Router {
    let (api, callbacks) = mainframe_cloud::service_routes(store.clone());
    let logout = Router::new()
        .route("/v1/auth/sign-out", post(identity::sign_out))
        .route("/v1/auth/sign-out-everywhere", post(identity::everywhere))
        .with_state(store.clone());
    let protected = api.merge(logout).layer(middleware::from_fn_with_state(
        store.clone(),
        identity::authenticate,
    ));
    let login = Router::new()
        .route("/v1/auth/refresh", post(identity::refresh))
        .with_state(store.clone())
        .merge(sign_in::routes(store, provider));
    protected
        .merge(login)
        .layer(
            CorsLayer::new()
                .allow_origin(origins)
                .allow_methods([
                    Method::GET,
                    Method::POST,
                    Method::PUT,
                    Method::PATCH,
                    Method::DELETE,
                ])
                .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE]),
        )
        .merge(callbacks)
        .layer(middleware::map_response(
            |mut response: axum::response::Response| async move {
                response
                    .headers_mut()
                    .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
                response
            },
        ))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let provider = github::Github::configured()?;
    let origins = env::var("MAINFRAME_CLOUD_ORIGINS")?
        .split(',')
        .map(|s| s.trim().parse())
        .collect::<Result<Vec<HeaderValue>, _>>()?;
    if origins
        .iter()
        .any(|o| o == "*" || o == "null" || o.is_empty())
    {
        return Err("Specify the allowed desktop origins.".into());
    }
    let port = env::var("MAINFRAME_CLOUD_PORT")?.parse::<u16>()?;
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let store = CloudStore::open(Path::new(&env::var("MAINFRAME_CLOUD_DATABASE")?))?;
    let public = app(store.clone(), provider, origins);
    if let Some(port) = env::var_os("MAINFRAME_CLOUD_QUEUE_PORT") {
        let port = port.to_string_lossy().parse::<u16>()?;
        let private = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
        tokio::try_join!(async { axum::serve(listener, public).await }, async {
            axum::serve(private, mainframe_cloud::queue_router(store)).await
        })?;
    } else {
        axum::serve(listener, public).await?;
    }
    Ok(())
}
